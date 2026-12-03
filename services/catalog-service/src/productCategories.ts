import { RequestHandler } from "express";
import { JwtPayload } from "jsonwebtoken";
import { Op, Transaction } from "sequelize";
import { Category, Product, ProductCategory } from "./catalogData";
import { CatalogRequest, categoryVisibleWhere, fail, uuid } from "./categories";

export const parseCategoryIds = (value: unknown): string[] => {
	let parsed = value;
	if (typeof parsed === "string") {
		try {
			parsed = parsed.trim().startsWith("[")
				? JSON.parse(parsed)
				: parsed.split(",").filter(Boolean);
		} catch {
			fail(400, "categoryIds must be an array of UUIDs");
		}
	}
	if (!Array.isArray(parsed))
		fail(400, "categoryIds must be an array of UUIDs");
	return [...new Set((parsed as unknown[]).map(uuid))].sort();
};
export const assignmentInput = (
	body: Record<string, unknown>,
): string[] | undefined => {
	if (body.categoryIds !== undefined) return parseCategoryIds(body.categoryIds);
	if (body.categoryId !== undefined)
		return body.categoryId === null || body.categoryId === ""
			? []
			: [uuid(body.categoryId)];
	return undefined;
};

export const validateAssignments = async (
	ids: string[],
	sellerId: string,
	productId?: string,
	transaction?: Transaction,
) => {
	const current = productId
		? await ProductCategory.findAll({ where: { productId }, transaction })
		: [];
	const retained = new Set(current.map((link) => link.categoryId));
	const categories = ids.length
		? await Category.findAll({
				where: { id: ids },
				transaction,
				...(transaction ? { lock: transaction.LOCK.SHARE } : {}),
			})
		: [];
	if (categories.length !== ids.length)
		fail(400, "A selected category does not exist");
	for (const category of categories) {
		if (category.isGlobal === false && category.createdBy !== sellerId)
			fail(403, "Cannot assign another seller's category");
		if (
			!retained.has(category.id) &&
			(category.isDeleted === true || category.isActive === false)
		)
			fail(400, "Cannot add an inactive or deleted category");
	}
};
export const prepareAssignments: RequestHandler = async (
	request: CatalogRequest,
	res,
	next,
) => {
	try {
		request.body = request.body ?? {};
		const product = request.params.id
			? await Product.findByPk(uuid(request.params.id))
			: null;
		if (request.params.id && !product) fail(404, "Product not found");
		if (
			product &&
			request.user?.role !== "ADMIN" &&
			product.sellerId !== request.user?.id
		)
			fail(403, "Product belongs to another seller");
		const ids = assignmentInput(request.body);
		if (ids !== undefined) {
			await validateAssignments(
				ids,
				product?.sellerId ?? request.user!.id,
				product?.id,
			);
			request.body.categoryIds = ids;
		}
		delete request.body.categoryId;
		res.locals.product = product;
		res.locals.categoryIds = ids;
		next();
	} catch (error) {
		next(error);
	}
};
export const replaceAssignments = async (
	product: Product,
	ids: string[],
	transaction: Transaction,
) => {
	await validateAssignments(ids, product.sellerId, product.id, transaction);
	await ProductCategory.destroy({
		where: { productId: product.id },
		transaction,
	});
	if (ids.length)
		await ProductCategory.bulkCreate(
			ids.map((categoryId) => ({ productId: product.id, categoryId })),
			{ transaction },
		);
};

export const serializeProducts = async (
	products: Product[],
	user?: JwtPayload,
) => {
	const ids = products.map((product) => product.id);
	const links = ids.length
		? await ProductCategory.findAll({
				where: { productId: ids },
				order: [["categoryId", "ASC"]],
			})
		: [];
	const categories = links.length
		? await Category.findAll({
				where: { id: links.map((link) => link.categoryId) },
			})
		: [];
	const byId = new Map(categories.map((category) => [category.id, category]));
	return products.map((product) => {
		const managing =
			user?.role === "ADMIN" ||
			(user?.role === "SELLER" && user.id === product.sellerId);
		const visible = links
			.filter(
				(link) => link.productId === product.id && byId.has(link.categoryId),
			)
			.map((link) => byId.get(link.categoryId)!)
			.filter((category) => {
				const owned =
					category.isGlobal !== false || category.createdBy === user?.id;
				return (
					(user?.role === "ADMIN" || owned) &&
					(managing ||
						(category.isActive !== false && category.isDeleted !== true))
				);
			});
		return {
			...product.toJSON(),
			categories: visible.map((category) => category.toJSON()),
			categoryIds: visible.map((category) => category.id),
			categoryId: visible[0]?.id ?? null,
		};
	});
};

export const matchingProductIds = async (ids: string[], user?: JwtPayload) => {
	const categories = await Category.findAll({
		where: { [Op.and]: [{ id: ids }, categoryVisibleWhere(user)] },
	});
	const links = categories.length
		? await ProductCategory.findAll({
				where: { categoryId: categories.map((category) => category.id) },
			})
		: [];
	return [...new Set(links.map((link) => link.productId))];
};
