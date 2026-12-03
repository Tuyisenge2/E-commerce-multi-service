import { DataTypes, Model, Sequelize, UUIDV4 } from "sequelize";
import { User } from "./User";
import { Product } from "./product";

import { WishesAttributes, WishesCreationAttributes } from "../../types/model";

export class Wishes extends Model<WishesAttributes, WishesCreationAttributes> {
	declare id: string;
	declare userId: string;
	declare productId: string;

	public static associate(models: {
		User: typeof User;
		Product: typeof Product;
	}) {
		this.belongsTo(models.User, {
			foreignKey: "userId",
			as: "user",
		});

		this.belongsTo(models.Product, {
			foreignKey: "productId",
			as: "product",
		});
	}
}

const wish_model = (sequelize: Sequelize) => {
	Wishes.init(
		{
			id: {
				type: DataTypes.UUID,
				defaultValue: UUIDV4,
				primaryKey: true,
				allowNull: false,
			},
			userId: {
				type: DataTypes.UUID,
				allowNull: false,
			},
			productId: {
				type: DataTypes.UUID,
				allowNull: false,
				references: {
					model: "products",
					key: "id",
				},
			},
		},
		{
			sequelize,
			tableName: "wishes",
		},
	);

	return Wishes;
};

export default wish_model;
