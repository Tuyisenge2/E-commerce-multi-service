// docker compose exec -T order-service node < scripts/sales-regression.cjs
const assert = require('node:assert/strict');
const express = require('express');
const db = require('./dist/database/config/db.config');
const catalog = require('./dist/clients/catalogClient');
const auth = require('./dist/middlewares/auth').default;
const { requestErrorHandler } = require('./dist/requestErrors');

(async () => {
	const id = '46200b3f-1d51-4f43-b525-4be5c2da3401';
	let catalogFails = false;
	let orderStatus;
	const sale = { id, productId: 'product-a', orderId: 'order-a', status: 'pending', quantitySold: 3,
		toJSON() { return { id: this.id, productId: this.productId, status: this.status, quantitySold: this.quantitySold }; },
		async update(value) { Object.assign(this, value); } };
	db.default.Sales.findAll = async () => [sale];
	db.default.Sales.findByPk = async (value) => value === id ? sale : null;
	db.default.Order.findByPk = async () => ({ async update(value) { orderStatus = value.status; } });
	db.sequelizeConnection.transaction = async (run) => run({ LOCK: { UPDATE: 'UPDATE' } });
	catalog.getSaleProduct = async () => {
		if (catalogFails) throw new Error('Simulated catalog failure');
		return { id: 'product-a', sellerId: 'seller-a', name: 'Test product', price: 100, discount: 0, images: ['https://example.com/image.png'] };
	};
	auth.authenticateUser = (req, res, next) => {
		if (!req.headers['x-test-seller']) return res.sendStatus(401);
		req.user = { id: req.headers['x-test-seller'], role: 'SELLER' }; next();
	};
	auth.isSeller = (req, res, next) => req.user?.role === 'SELLER' ? next() : res.sendStatus(403);
	const app = express(); app.use(express.json());
	app.use('/sales', require('./dist/routes/salesRoute').default);
	app.get('/health', (_req, res) => res.sendStatus(200));
	app.use(requestErrorHandler);
	const server = app.listen(0, '127.0.0.1');
	await new Promise(resolve => server.once('listening', resolve));
	const base = `http://127.0.0.1:${server.address().port}`;
	const headers = { 'x-test-seller': 'seller-a', 'Content-Type': 'application/json' };
	try {
		assert.equal((await fetch(base + '/sales')).status, 401);
		let response = await fetch(base + '/sales', { headers });
		assert.equal(response.status, 200); assert.equal((await response.json()).data[0].soldProducts.name, 'Test product');
		response = await fetch(base + '/sales', { headers: { ...headers, 'x-test-seller': 'seller-b' } });
		assert.deepEqual((await response.json()).data, []);
		assert.equal((await fetch(base + '/sales/' + id, { headers: { ...headers, 'x-test-seller': 'seller-b' } })).status, 404);
		assert.equal((await fetch(base + '/sales/' + id, { headers })).status, 200);
		const body = JSON.stringify({ status: 'delivered', deliveryDate: '2099-01-01' });
		response = await fetch(base + '/sales/' + id + '/status', { method: 'PATCH', headers, body });
		assert.equal(response.status, 200); assert.equal(orderStatus, 'delivered');
		response = await fetch(base + '/sales/' + id + '/status', { method: 'PATCH', headers, body: JSON.stringify({ status: 'invalid' }) });
		assert.equal(response.status, 400);
		assert.equal((await fetch(base + '/sales/' + id + '/status', { method: 'PATCH', headers: { ...headers, 'x-test-seller': 'seller-b' }, body })).status, 404);
		catalogFails = true;
		assert.equal((await fetch(base + '/sales', { headers })).status, 500);
		assert.equal((await fetch(base + '/health')).status, 200);
		console.log('PASS: sales response, authentication, seller isolation, detail, validated status updates, order status, and error recovery');
	} finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
})().catch(error => { console.error(error); process.exitCode = 1; });
