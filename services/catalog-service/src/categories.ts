import { Router, Request, RequestHandler } from "express";
import { JwtPayload } from "jsonwebtoken";
import Joi from "joi";
import { Op, WhereOptions } from "sequelize";
import { Category, Product, ProductCategory, db } from "./catalogData";
import { asyncHandler } from "./requestErrors";

export type CatalogRequest = Request & { user?: JwtPayload };
export const categoryPayload = (category: Category) => ({
	...category.get({ plain: true }),
	isGlobal: category.isGlobal !== false,
	isActive: category.isActive !== false,
	isDeleted: category.isDeleted === true,
});
export const icons = [
	"package",
	"laptop",
	"smartphone",
	"tv",
	"gamepad-2",
	"camera",
	"shirt",
	"shopping-bag",
	"home",
	"car",
	"book-open",
	"heart",
	"utensils",
	"wrench",
	"gift",
	"music",
	"watch",
	"bike",
	"baby",
	"dog",
];
export const fail = (status: number, message: string): never => {
	throw Object.assign(new Error(message), { status });
};
export const uuid = (value: unknown) => {
	if (Joi.string().guid().required().validate(value).error)
		fail(400, "Invalid category or product ID");
	return (value as string).toLowerCase();
};
const normalizeName = (name: string) => name.trim().replace(/\s+/g, " ");
const schema = Joi.object({
	name: Joi.string().trim().min(1).max(255),
	description: Joi.string().allow("").max(255),
	icon: Joi.string()
		.valid(...icons)
		.allow(null),
	isGlobal: Joi.boolean().allow(null),
	isActive: Joi.boolean().allow(null),
	isDeleted: Joi.boolean().allow(null),
});
export const categoryVisibleWhere = (user?: JwtPayload): WhereOptions => ({
	[Op.and]: [
		{ [Op.or]: [{ isActive: true }, { isActive: null }] },
		{ [Op.or]: [{ isDeleted: false }, { isDeleted: null }] },
		user?.role === "ADMIN"
			? {}
			: {
					[Op.or]: [
						{ isGlobal: true },
						{ isGlobal: null },
						...(user?.id ? [{ isGlobal: false, createdBy: user.id }] : []),
					],
				},
	],
});
const canManage = (category: Category, user?: JwtPayload) =>
	user?.role === "ADMIN" ||
	(user?.role === "SELLER" &&
		category.isGlobal === false &&
		category.createdBy === user.id);

const categoryBody = (input: unknown, creating: boolean) => {
	const { error, value } = (
		creating
			? schema.fork(["name", "description"], (field) => field.required())
			: schema
	).validate(input);
	if (error) fail(400, error.message);
	return {
		...value,
		...(value.name !== undefined ? { name: normalizeName(value.name) } : {}),
	};
};
const editableCategory = async (req: CatalogRequest) => {
	const category = await Category.findByPk(uuid(req.params.id));
	if (!category || !canManage(category, req.user))
		fail(404, "Category not found");
	return category!;
};
export const categoryRouter = (
	auth: RequestHandler,
	seller: RequestHandler,
) => {
	const router = Router();
	const identify: RequestHandler = (req: CatalogRequest, res, next) => {
		if (
			req.headers.authorization ||
			req.query.scope === "manage" ||
			req.query.scope === "select"
		)
			return auth(req, res, next);
		next();
	};
	router.get("/icons", (_req, res) => res.json(icons));
	router.get(
		"/",
		asyncHandler(identify),
		asyncHandler(async (req: CatalogRequest, res) => {
			const scope = req.query.scope;
			if (scope && !["manage", "select"].includes(String(scope)))
				fail(400, "Invalid category scope");
			if (scope === "manage") {
				if (!["ADMIN", "SELLER"].includes(req.user?.role))
					fail(403, "Seller or admin access required");
				const where: WhereOptions =
					req.user?.role === "ADMIN"
						? {}
						: { isGlobal: false, createdBy: req.user!.id };
				const managed = await Category.findAll({
					where,
					order: [["name", "ASC"]],
				});
				return res.json(managed.map(categoryPayload));
			}
			const viewer =
				scope === "select"
					? req.user
					: req.query.sellerId
						? { id: uuid(req.query.sellerId), role: "STORE_VISITOR" }
						: undefined;
			const visible = await Category.findAll({
				where: categoryVisibleWhere(viewer),
				order: [["name", "ASC"]],
			});
			return res.json(visible.map(categoryPayload));
		}),
	);
	router.get(
		"/:id",
		asyncHandler(identify),
		asyncHandler(async (req: CatalogRequest, res) => {
			const category = await Category.findOne({
				where: {
					[Op.and]: [
						{ id: uuid(req.params.id) },
						categoryVisibleWhere(req.user),
					],
				},
			});
			if (!category) fail(404, "Category not found");
			return res.json(categoryPayload(category!));
		}),
	);
	router.post(
		"/",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const body = categoryBody(req.body, true);
			const isAdmin = req.user?.role === "ADMIN";
			if (!isAdmin && body.isGlobal !== undefined && body.isGlobal !== false)
				fail(403, "Only admins can create global categories");
			const created = await Category.create({
				...body,
				isGlobal: body.isGlobal ?? isAdmin,
				isActive: body.isActive ?? true,
				isDeleted: body.isDeleted ?? false,
				createdBy: req.user!.id,
			});
			return res.status(201).json(categoryPayload(created));
		}),
	);
	router.patch(
		"/:id",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const body = categoryBody(req.body, false);
			if (
				req.user?.role !== "ADMIN" &&
				body.isGlobal !== undefined &&
				body.isGlobal !== false
			)
				fail(403, "Only admins can change global scope");
			const category = await db.transaction(async (transaction) => {
				const current = await Category.findByPk(uuid(req.params.id), {
					transaction,
					lock: transaction.LOCK.UPDATE,
				});
				if (!current || !canManage(current, req.user))
					fail(404, "Category not found");
				if (body.isGlobal === false && current!.isGlobal !== false) {
					const owner = current!.createdBy ?? req.user!.id;
					const links = await ProductCategory.findAll({
						where: { categoryId: current!.id },
						transaction,
					});
					const incompatible = links.length
						? await Product.count({
								where: {
									id: links.map((link) => link.productId),
									sellerId: { [Op.ne]: owner },
								},
								transaction,
							})
						: 0;
					if (incompatible)
						fail(
							409,
							"This global category is used by other sellers and cannot become private",
						);
					body.createdBy = owner;
				}
				await current!.update(body, { transaction });
				return current!;
			});
			return res.json(categoryPayload(category));
		}),
	);
	router.delete(
		"/:id",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const category = await editableCategory(req);
			await category.update({ isDeleted: true });
			return res.json(categoryPayload(category));
		}),
	);
	router.post(
		"/:id/restore",
		asyncHandler(auth),
		asyncHandler(seller),
		asyncHandler(async (req: CatalogRequest, res) => {
			const category = await editableCategory(req);
			await category.update({ isDeleted: false });
			return res.json(categoryPayload(category));
		}),
	);
	return router;
};
