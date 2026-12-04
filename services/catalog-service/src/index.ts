import { asyncHandler, requestErrorHandler } from "./requestErrors";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import { JwtPayload } from "jsonwebtoken";
import { DataTypes, Model } from "sequelize";
import { validateAccessToken } from "./clients/userClient";
import { corsOptions } from "./config/cors";
import { db, Product } from "./catalogData";
import { categoryRouter } from "./categories";
import { productRouter } from "./products";
import { serializeProducts } from "./productCategories";
import { startKeepAlive } from "./keepAlive";

class Review extends Model {
	declare id: string;
	declare userId: string;
	declare productId: string;
	declare feedBack: string;
	declare ratings: number;
}
Review.init(
	{
		id: {
			type: DataTypes.UUID,
			defaultValue: DataTypes.UUIDV4,
			primaryKey: true,
		},
		userId: { type: DataTypes.UUID, allowNull: false },
		productId: { type: DataTypes.UUID, allowNull: false },
		feedBack: { type: DataTypes.STRING, allowNull: false },
		ratings: { type: DataTypes.FLOAT, allowNull: false },
	},
	{ sequelize: db, tableName: "reviews" },
);
class Wish extends Model {
	declare id: string;
	declare userId: string;
	declare productId: string;
}
Wish.init(
	{
		id: {
			type: DataTypes.UUID,
			defaultValue: DataTypes.UUIDV4,
			primaryKey: true,
		},
		userId: { type: DataTypes.UUID, allowNull: false },
		productId: { type: DataTypes.UUID, allowNull: false },
	},
	{ sequelize: db, tableName: "wishes" },
);

type AuthRequest = Request & { user?: JwtPayload };
const auth = async (req: AuthRequest, res: Response, next: NextFunction) => {
	const token = req.headers.authorization?.replace("Bearer ", "");
	if (!token) {
		return res.status(401).json({ message: "Please login to continue" });
	}
	try {
		req.user = await validateAccessToken(token);
		return next();
	} catch {
		return res.status(401).json({ message: "Invalid or expired token" });
	}
};
const seller = (req: AuthRequest, res: Response, next: NextFunction) =>
	req.user?.role === "SELLER" || req.user?.role === "ADMIN"
		? next()
		: res.status(403).json({ message: "Seller access required" });
/** Buyers, and sellers shopping on someone else's store, can buy, review and wishlist. */
const buyer = (req: AuthRequest, res: Response, next: NextFunction) =>
	req.user?.role === "BUYER" || req.user?.role === "SELLER"
		? next()
		: res.status(403).json({ message: "Buyer access required" });
/** Stops sellers reviewing or wishlisting their own products. */
const notOwnProduct =
	(action: string) =>
	async (req: AuthRequest, res: Response, next: NextFunction) => {
		const product = req.body?.productId
			? await Product.findByPk(String(req.body.productId))
			: null;
		if (!product) return res.status(404).json({ message: "Product not found" });
		if (product.get("sellerId") === req.user?.id)
			{return res
				.status(403)
				.json({ message: `You can't ${action} your own product` });}
		return next();
	};
const app = express();
app.use(cors(corsOptions));
app.use(express.json());
app.use("/api/v1/categories", categoryRouter(auth, seller));
app.use("/api/v1/products", productRouter(auth, seller));
app.get(
	"/health",
	asyncHandler((_req, res) =>
		res.json({ service: "catalog-service", status: "ok" }),
	),
);
app.get(
	"/internal/products/:id",
	asyncHandler(async (req, res) => {
		const item = await Product.findByPk(req.params.id);
		return item
			? res.json((await serializeProducts([item]))[0])
			: res.status(404).json({ message: "Product not found" });
	}),
);
app.get(
	"/api/v1/products/:id/reviews",
	asyncHandler(async (req, res) =>
		res.json(await Review.findAll({ where: { productId: req.params.id } })),
	),
);
app.get(
	"/api/v1/reviews",
	asyncHandler(async (_req, res) => res.json(await Review.findAll())),
);
app.post(
	"/api/v1/reviews",
	asyncHandler(auth),
	asyncHandler(buyer),
	asyncHandler(notOwnProduct("review")),
	asyncHandler(async (req: AuthRequest, res) =>
		res
			.status(201)
			.json(await Review.create({ ...req.body, userId: req.user?.id })),
	),
);
app.patch(
	"/api/v1/reviews/:id",
	asyncHandler(auth),
	asyncHandler(async (req, res) => {
		const item = await Review.findByPk(req.params.id);
		if (!item) return res.status(404).json({ message: "Review not found" });
		await item.update(req.body);
		return res.json(item);
	}),
);
app.delete(
	"/api/v1/reviews/:id",
	asyncHandler(auth),
	asyncHandler(async (req, res) => {
		const item = await Review.findByPk(req.params.id);
		if (!item) return res.status(404).json({ message: "Review not found" });
		await item.destroy();
		return res.json({ message: "Review deleted" });
	}),
);
app.post(
	"/api/v1/wishes",
	asyncHandler(auth),
	asyncHandler(buyer),
	asyncHandler(notOwnProduct("wishlist")),
	asyncHandler(async (req: AuthRequest, res) => {
		const existing = await Wish.findOne({
			where: { productId: req.body.productId, userId: req.user?.id },
		});
		if (existing) {
			await existing.destroy();
			return res.json({ message: "Product removed from wishlist" });
		}
		return res.status(201).json(
			await Wish.create({
				productId: req.body.productId,
				userId: req.user?.id,
			}),
		);
	}),
);
app.get(
	"/api/v1/wishes",
	asyncHandler(auth),
	asyncHandler(async (req: AuthRequest, res) =>
		res.json(await Wish.findAll({ where: { userId: req.user?.id } })),
	),
);
app.use(requestErrorHandler);

db.authenticate()
	.then(() =>
		app.listen(Number(process.env.PORT ?? 3002), () =>
			{
				console.log(`catalog-service listening on ${process.env.PORT ?? 3002}`);
				startKeepAlive("catalog-service");
			},
		),
	)
	.catch((error) => {
		console.error("Unable to connect to catalog database", error);
		process.exit(1);
	});
