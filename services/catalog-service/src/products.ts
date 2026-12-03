import { Router, RequestHandler } from "express";
import { Op, WhereOptions } from "sequelize";
import { Category, Product, ProductCategory, db } from "./catalogData";
import { CatalogRequest, categoryVisibleWhere, fail, uuid } from "./categories";
import {
	matchingProductIds,
	parseCategoryIds,
	prepareAssignments,
	replaceAssignments,
	serializeProducts,
} from "./productCategories";
import { parseProductUpload, prepareProductImages } from "./productUpload";
import { asyncHandler } from "./requestErrors";
import cloudinary from "./helpers/cloudinary";

const listProducts = async (req: CatalogRequest, publicOnly: boolean) => {
	const viewer =
		req.user ??
		(req.query.sellerId
			? { id: uuid(req.query.sellerId), role: "STORE_VISITOR" }
			: undefined);
	const conditions: WhereOptions[] = publicOnly ? [{ isAvailable: true }] : [];
	if (req.query.sellerId)
		conditions.push({ sellerId: uuid(req.query.sellerId) });
	const name = req.query.q ?? req.query.name;
	if (name) conditions.push({ name: { [Op.iLike]: `%${String(name)}%` } });
	const price: { [Op.gte]?: number; [Op.lte]?: number } = {};
	for (const [key, operator] of [
		["minPrice", Op.gte],
		["maxPrice", Op.lte],
	] as const) {
		if (req.query[key] !== undefined) {
			const value = Number(req.query[key]);
			if (!Number.isFinite(value) || value < 0)
				fail(400, "Invalid price filter");
			price[operator] = value;
		}
	}
	if (Reflect.ownKeys(price).length) conditions.push({ price });
	let categories =
		req.query.categoryIds !== undefined
			? parseCategoryIds(req.query.categoryIds)
			: req.query.categoryId
				? [uuid(req.query.categoryId)]
				: undefined;
	if (req.query.categoryName) {
		const found = await Category.findAll({
			where: {
				[Op.and]: [
					{ name: { [Op.iLike]: String(req.query.categoryName).trim() } },
					categoryVisibleWhere(viewer),
				],
			},
		});
		categories = found.map((category) => category.id);
	}
	if (categories !== undefined)
		conditions.push({ id: await matchingProductIds(categories, viewer) });
	const paginated =
		req.query.page !== undefined || req.query.limit !== undefined;
	const page = Number(req.query.page ?? 1),
		limit = Number(req.query.limit ?? 20);
	if (
		paginated &&
		(!Number.isInteger(page) ||
			page < 1 ||
			!Number.isInteger(limit) ||
			limit < 1 ||
			limit > 100)
	)
		fail(400, "Use page >= 1 and limit between 1 and 100");
	const where = { [Op.and]: conditions };
	const products = await Product.findAll({
		where,
		order: [
			["createdAt", "DESC"],
			["id", "ASC"],
		],
		...(paginated ? { limit, offset: (page - 1) * limit } : {}),
	});
	const data = await serializeProducts(products, viewer);
	return paginated
		? { data, total: await Product.count({ where }), page, limit }
		: data;
};

const productForWrite = async (req: CatalogRequest) => {
	const product = await Product.findByPk(uuid(req.params.id));
	if (!product) fail(404, "Product not found");
	if (req.user?.role !== "ADMIN" && product!.sellerId !== req.user?.id)
		fail(403, "Product belongs to another seller");
	return product!;
};

export const productRouter = (auth: RequestHandler, seller: RequestHandler) => {
	const router = Router();
	const identify: RequestHandler = (req, res, next) =>
		req.headers.authorization ? auth(req, res, next) : next();
	router.get(
		"/search",
		asyncHandler(identify),
		asyncHandler(async (req, res) => res.json(await listProducts(req, true))),
	);
	router.get(
		"/guest-products",
		asyncHandler(identify),
		asyncHandler(async (req, res) => res.json(await listProducts(req, true))),
	);
	router.get(
		"/",
		asyncHandler(auth),
		asyncHandler(async (req, res) => res.json(await listProducts(req, false))),
	);
	router.get(
		"/:id",
		asyncHandler(identify),
		asyncHandler(async (req: CatalogRequest, res) => {
			const product = await Product.findByPk(uuid(req.params.id));
			if (!product) fail(404, "Product not found");
			return res.json((await serializeProducts([product!], req.user))[0]);
		}),
	);
	const saveProduct =
		(updating: boolean): RequestHandler =>
		async (request: CatalogRequest, res, next) => {
			let committed = false;
			try {
				const {
					categoryIds: ignored,
					categoryId: legacy,
					...attributes
				} = request.body;
				const product = await db.transaction(async (transaction) => {
					const item = updating
						? await Product.findByPk(request.params.id, {
								transaction,
								lock: transaction.LOCK.UPDATE,
							})
						: await Product.create(
								{ ...attributes, sellerId: request.user!.id },
								{ transaction },
							);
					if (!item) fail(404, "Product not found");
					if (updating) {
						if (
							request.user?.role !== "ADMIN" &&
							item!.sellerId !== request.user?.id
						)
							fail(403, "Product belongs to another seller");
						await item!.update(attributes, { transaction });
					}
					const ids: string[] | undefined = res.locals.categoryIds;
					if (ids !== undefined)
						await replaceAssignments(item!, ids, transaction);
					return item!;
				});
				committed = true;
				res
					.status(updating ? 200 : 201)
					.json((await serializeProducts([product], request.user))[0]);
			} catch (error) {
				if (!committed)
					await Promise.allSettled(
						(res.locals.uploadedImageIds ?? []).map((id: string) =>
							cloudinary.uploader.destroy(id),
						),
					);
				next(error);
			}
		};
	router.post(
		"/",
		asyncHandler(auth),
		asyncHandler(seller),
		parseProductUpload,
		prepareAssignments,
		prepareProductImages(),
		saveProduct(false),
	);
	router.patch(
		"/:id",
		asyncHandler(auth),
		asyncHandler(seller),
		parseProductUpload,
		prepareAssignments,
		prepareProductImages(true),
		saveProduct(true),
	);
	router.patch(
		"/:id/availability-status",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const product = await productForWrite(req);
			await product.update({ isAvailable: !product.isAvailable });
			return res.json((await serializeProducts([product], req.user))[0]);
		}),
	);
	router.delete(
		"/:id",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const product = await productForWrite(req);
			await product.destroy();
			return res.json({ message: "Product deleted" });
		}),
	);
	router.post(
		"/recommended",
		asyncHandler(auth),
		asyncHandler(async (req: CatalogRequest, res) => {
			const product = await Product.findByPk(uuid(req.body.id));
			if (!product) fail(404, "Product not found");
			const source = await ProductCategory.findAll({
				where: { productId: product!.id },
			});
			const candidates = await matchingProductIds(
				source.map((link) => link.categoryId),
				req.user,
			);
			const products = await Product.findAll({
				where: {
					id: { [Op.in]: candidates, [Op.ne]: product!.id },
					isAvailable: true,
				},
				limit: 5,
				order: [["createdAt", "DESC"]],
			});
			return res.json(await serializeProducts(products, req.user));
		}),
	);
	return router;
};
