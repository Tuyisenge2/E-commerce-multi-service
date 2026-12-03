import { QueryTypes } from "sequelize";
import { db } from "./catalogData";

export const migrateCategories = async () => {
	const schema = process.env.DB_SCHEMA || "catalog";
	if (!/^[a-z_][a-z0-9_]*$/i.test(schema)) throw new Error("Invalid DB_SCHEMA");
	const s = `"${schema}"`;
	await db.transaction(async (transaction) => {
		const run = (sql: string) => db.query(sql, { transaction });
		await run("SELECT pg_advisory_xact_lock(782319402)");
		await run(
			`CREATE TABLE IF NOT EXISTS ${s}.catalog_migrations (name text PRIMARY KEY, "appliedAt" timestamptz NOT NULL DEFAULT now())`,
		);
		const applied = await db.query(
			`SELECT name FROM ${s}.catalog_migrations WHERE name = '20261107-category-many-to-many'`,
			{ transaction, type: QueryTypes.SELECT },
		);
		if (applied.length) return;
		await run(
			`LOCK TABLE ${s}.categories, ${s}.products IN ACCESS EXCLUSIVE MODE`,
		);
		await run(
			`ALTER TABLE ${s}.categories ADD COLUMN IF NOT EXISTS icon varchar(255), ADD COLUMN IF NOT EXISTS "isGlobal" boolean, ADD COLUMN IF NOT EXISTS "isActive" boolean, ADD COLUMN IF NOT EXISTS "isDeleted" boolean, ADD COLUMN IF NOT EXISTS "createdBy" uuid`,
		);
		const duplicates = await db.query(
			`SELECT array_agg(id) AS ids FROM ${s}.categories GROUP BY COALESCE("isGlobal", true), CASE WHEN COALESCE("isGlobal", true) THEN NULL ELSE "createdBy" END, lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')) HAVING count(*) > 1`,
			{ transaction, type: QueryTypes.SELECT },
		);
		if (duplicates.length)
			throw new Error(
				`Resolve category name duplicates before migration: ${JSON.stringify(duplicates)}`,
			);
		const orphans = await db.query(
			`SELECT p.id FROM ${s}.products p LEFT JOIN ${s}.categories c ON c.id = p."categoryId" WHERE p."categoryId" IS NOT NULL AND c.id IS NULL`,
			{ transaction, type: QueryTypes.SELECT },
		);
		if (orphans.length)
			throw new Error(
				`Products reference missing categories: ${JSON.stringify(orphans)}`,
			);
		await run(
			`CREATE UNIQUE INDEX categories_global_name_unique ON ${s}.categories ((lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')))) WHERE COALESCE("isGlobal", true)`,
		);
		await run(
			`CREATE UNIQUE INDEX categories_seller_name_unique ON ${s}.categories ("createdBy", (lower(regexp_replace(btrim(name), '[[:space:]]+', ' ', 'g')))) WHERE NOT COALESCE("isGlobal", true)`,
		);
		await run(
			`ALTER TABLE ${s}.categories ADD CONSTRAINT categories_private_creator CHECK (COALESCE("isGlobal", true) OR "createdBy" IS NOT NULL)`,
		);
		await run(
			`CREATE TABLE ${s}.product_categories ("productId" uuid NOT NULL REFERENCES ${s}.products(id) ON DELETE CASCADE, "categoryId" uuid NOT NULL REFERENCES ${s}.categories(id) ON DELETE RESTRICT, PRIMARY KEY ("productId", "categoryId"))`,
		);
		await run(
			`CREATE INDEX product_categories_category_idx ON ${s}.product_categories ("categoryId", "productId")`,
		);
		await run(
			`INSERT INTO ${s}.product_categories ("productId", "categoryId") SELECT id, "categoryId" FROM ${s}.products WHERE "categoryId" IS NOT NULL ON CONFLICT DO NOTHING`,
		);
		const missing = await db.query(
			`SELECT p.id FROM ${s}.products p WHERE p."categoryId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ${s}.product_categories pc WHERE pc."productId" = p.id AND pc."categoryId" = p."categoryId")`,
			{ transaction, type: QueryTypes.SELECT },
		);
		if (missing.length)
			throw new Error("Category assignment verification failed");
		await run(
			`ALTER TABLE ${s}.products ALTER COLUMN "categoryId" DROP NOT NULL`,
		);
		await run(
			`INSERT INTO ${s}.catalog_migrations (name) VALUES ('20261107-category-many-to-many')`,
		);
	});
};

if (require.main === module) {
	migrateCategories()
		.then(() => console.log("Category migration complete"))
		.catch((error) => {
			console.error(error.message);
			process.exitCode = 1;
		})
		.finally(() => db.close());
}
