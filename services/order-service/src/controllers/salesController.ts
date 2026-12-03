import { Response } from "express";
import Joi from "joi";
import databaseModels, { sequelizeConnection } from "../database/config/db.config";
import { ExpandedRequest } from "../middlewares/auth";
import { getSaleProduct, SaleProduct } from "../clients/catalogClient";
import { sendResponse } from "../utils/http.exception";

const allSales = async (req: ExpandedRequest, res: Response) => {
	const sales = await databaseModels.Sales.findAll({ order: [["createdAt", "DESC"]] });
	const products = new Map<string, SaleProduct | null>();
	const result = [];
	for (const sale of sales) {
		if (!products.has(sale.productId)) products.set(sale.productId, await getSaleProduct(sale.productId));
		const product = products.get(sale.productId);
		if (product?.sellerId === req.user?.id) result.push({ ...sale.toJSON(), soldProducts: product });
	}
	return sendResponse(res, 200, "SUCCESS", "Sales retrieved successfully", result);
};

const findSellerSale = async (id: string, sellerId: string) => {
	if (Joi.string().guid().required().validate(id).error) return null;
	const sale = await databaseModels.Sales.findByPk(id);
	if (!sale) return null;
	const product = await getSaleProduct(sale.productId);
	if (!product || product.sellerId !== sellerId) return null;
	return { sale, product };
};

const singleSale = async (req: ExpandedRequest, res: Response) => {
	const found = await findSellerSale(req.params.id, req.user!.id);
	if (!found) return sendResponse(res, 404, "NOT FOUND", "Sale not found");
	return sendResponse(res, 200, "SUCCESS", "Sale retrieved successfully", {
		...found.sale.toJSON(), soldProducts: found.product,
	});
};

const updateOrderStatus = async (req: ExpandedRequest, res: Response) => {
	const found = await findSellerSale(req.params.id, req.user!.id);
	if (!found) return sendResponse(res, 404, "NOT FOUND", "Sale not found");
	const { status, deliveryDate } = req.body;
	await sequelizeConnection.transaction(async (transaction) => {
		const order = await databaseModels.Order.findByPk(found.sale.orderId, { transaction, lock: transaction.LOCK.UPDATE });
		await found.sale.update({ status: status.toLowerCase(), deliveryDate }, { transaction });
		const sales = await databaseModels.Sales.findAll({ where: { orderId: found.sale.orderId }, transaction });
		const nextStatus = sales.some((sale) => sale.status === "canceled") ? "canceled"
			: sales.every((sale) => sale.status === "delivered") ? "delivered" : "pending";
		if (order) await order.update({ status: nextStatus }, { transaction });
	});
	return sendResponse(res, 200, "SUCCESS", "Sale status updated successfully", {
		...found.sale.toJSON(), soldProducts: found.product,
	});
};

export default { allSales, singleSale, updateOrderStatus };
