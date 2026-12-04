import { DataTypes, Model, Optional, Sequelize, UUIDV4 } from "sequelize";

export const SELLER_APPLICATION_STATUSES = [
	"pending",
	"approved",
	"rejected",
	"cancelled",
] as const;
export type SellerApplicationStatus =
	(typeof SELLER_APPLICATION_STATUSES)[number];

export interface SellerApplicationAttributes {
	id: string;
	userId: string;
	status: SellerApplicationStatus;
	storeName: string;
	phone: string;
	description: string;
	reviewedBy: string | null;
	reviewNote: string | null;
	submittedAt: Date;
	reviewedAt: Date | null;
	createdAt?: Date;
	updatedAt?: Date;
}

type SellerApplicationCreation = Optional<
	SellerApplicationAttributes,
	"id" | "status" | "reviewedBy" | "reviewNote" | "reviewedAt"
>;

export class SellerApplication extends Model<
	SellerApplicationAttributes,
	SellerApplicationCreation
> {
	declare id: string;
	declare userId: string;
	declare status: SellerApplicationStatus;
	declare storeName: string;
	declare phone: string;
	declare description: string;
	declare reviewedBy: string | null;
	declare reviewNote: string | null;
	declare submittedAt: Date;
	declare reviewedAt: Date | null;
	declare createdAt: Date;
	declare updatedAt: Date;
}

const sellerApplicationModel = (sequelize: Sequelize) => {
	SellerApplication.init(
		{
			id: {
				type: DataTypes.UUID,
				defaultValue: UUIDV4,
				primaryKey: true,
				allowNull: false,
			},
			userId: { type: DataTypes.UUID, allowNull: false },
			status: {
				type: DataTypes.ENUM(...SELLER_APPLICATION_STATUSES),
				allowNull: false,
				defaultValue: "pending",
			},
			storeName: { type: DataTypes.STRING(80), allowNull: false },
			phone: { type: DataTypes.STRING(20), allowNull: false },
			description: { type: DataTypes.TEXT, allowNull: false },
			reviewedBy: { type: DataTypes.UUID, allowNull: true },
			reviewNote: { type: DataTypes.TEXT, allowNull: true },
			submittedAt: { type: DataTypes.DATE, allowNull: false },
			reviewedAt: { type: DataTypes.DATE, allowNull: true },
		},
		{ sequelize, tableName: "seller_applications" },
	);
	return SellerApplication;
};

export default sellerApplicationModel;
