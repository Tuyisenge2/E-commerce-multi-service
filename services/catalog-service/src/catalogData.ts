import { DataTypes, Model, Sequelize } from "sequelize";

const mode = process.env.DEV_MODE ?? "development";
const databaseUrl =
	mode === "production"
		? process.env.DB_PROD_URL
		: mode === "test"
			? process.env.DB_TEST_URL
			: process.env.DB_DEV_URL;
export const db = new Sequelize(databaseUrl ?? "", {
	dialect: "postgres",
	define: { schema: process.env.DB_SCHEMA || "catalog" },
	dialectOptions:
		process.env.DB_HOSTED_MODE === "hosted"
			? { ssl: { require: true, rejectUnauthorized: true } }
			: {},
	logging: false,
});

export class Category extends Model {
	declare id: string;
	declare name: string;
	declare description: string;
	declare icon: string | null;
	declare isGlobal: boolean | null;
	declare isActive: boolean | null;
	declare isDeleted: boolean | null;
	declare createdBy: string | null;
}
Category.init(
	{
		id: {
			type: DataTypes.UUID,
			defaultValue: DataTypes.UUIDV4,
			primaryKey: true,
		},
		name: { type: DataTypes.STRING, allowNull: false },
		description: { type: DataTypes.STRING, allowNull: false },
		icon: DataTypes.STRING,
		isGlobal: DataTypes.BOOLEAN,
		isActive: DataTypes.BOOLEAN,
		isDeleted: DataTypes.BOOLEAN,
		createdBy: DataTypes.UUID,
	},
	{ sequelize: db, tableName: "categories" },
);

export class Product extends Model {
	declare id: string;
	declare name: string;
	declare price: number;
	declare images: string[];
	declare discount: number;
	declare quantity: number;
	declare sellerId: string;
	declare expiryDate: Date;
	declare isAvailable: boolean;
}
Product.init(
	{
		id: {
			type: DataTypes.UUID,
			defaultValue: DataTypes.UUIDV4,
			primaryKey: true,
		},
		name: { type: DataTypes.STRING, allowNull: false },
		price: { type: DataTypes.FLOAT, allowNull: false },
		images: { type: DataTypes.ARRAY(DataTypes.STRING), allowNull: false },
		discount: { type: DataTypes.FLOAT, allowNull: false },
		quantity: { type: DataTypes.INTEGER, allowNull: false },
		sellerId: { type: DataTypes.UUID, allowNull: false },
		expiryDate: { type: DataTypes.DATE, allowNull: false },
		isAvailable: { type: DataTypes.BOOLEAN, defaultValue: true },
	},
	{ sequelize: db, tableName: "products" },
);

export class ProductCategory extends Model {
	declare productId: string;
	declare categoryId: string;
}
ProductCategory.init(
	{
		productId: { type: DataTypes.UUID, primaryKey: true },
		categoryId: { type: DataTypes.UUID, primaryKey: true },
	},
	{ sequelize: db, tableName: "product_categories", timestamps: false },
);
Product.belongsToMany(Category, {
	through: ProductCategory,
	foreignKey: "productId",
	otherKey: "categoryId",
	as: "categories",
});
Category.belongsToMany(Product, {
	through: ProductCategory,
	foreignKey: "categoryId",
	otherKey: "productId",
	as: "products",
});
