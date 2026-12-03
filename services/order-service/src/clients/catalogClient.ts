export interface SaleProduct {
	id: string;
	sellerId: string;
	name: string;
	price: number;
	discount: number;
	images: string[];
}

export const getSaleProduct = async (productId: string): Promise<SaleProduct | null> => {
	const baseUrl = process.env.CATALOG_SERVICE_URL ?? "http://catalog-service:3002";
	const response = await fetch(`${baseUrl}/internal/products/${encodeURIComponent(productId)}`, {
		signal: AbortSignal.timeout(5000),
	});
	if (response.status === 404) return null;
	if (!response.ok) throw new Error("Catalog service unavailable");
	return await response.json() as SaleProduct;
};
