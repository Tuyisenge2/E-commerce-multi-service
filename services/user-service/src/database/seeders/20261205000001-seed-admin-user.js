'use strict';

/**
 * Seeds the admin account:  admin@gmail.com / 12345678  (role ADMIN).
 *
 * The password is stored as a precomputed bcrypt hash (cost 10), so this seeder
 * runs anywhere without the native bcrypt module. Login compares with bcrypt as
 * usual.
 *
 * Safe to run more than once: if the account already exists it is made an
 * active, verified ADMIN again and its password is reset to the one above.
 * Needs the roles seeder first (20261204000000-seed-roles.js).
 *
 * ⚠ Development credentials. Change this password after the first login on any
 *   database other people can reach.
 *
 * Run: npx sequelize-cli db:seed --seed 20261205000001-seed-admin-user.js
 */
const EMAIL = 'admin@gmail.com';
const PASSWORD_HASH = '$2b$10$5uYFyP9baXtN.z6JUvEMVufDqLXT9SPjOGBOyGtezrhGRg5N8FQ1K'; // "12345678"

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    const run = (sql, replacements) =>
      queryInterface.sequelize.query(sql, { replacements });

    const [roles] = await run(
      `SELECT id FROM users.roles WHERE "roleName" = 'ADMIN' LIMIT 1`,
    );
    if (!roles.length) {
      throw new Error(
        'ADMIN role not found. Run the roles seeder first: 20261204000000-seed-roles.js',
      );
    }
    const adminRoleId = roles[0].id;

    const [existing] = await run(
      `SELECT id FROM users.users WHERE email = :email LIMIT 1`,
      { email: EMAIL },
    );

    if (existing.length) {
      await run(
        `UPDATE users.users
         SET role = :role, password = :hash, "confirmPassword" = :hash,
             "isVerified" = true, "isActive" = true, "isPasswordExpired" = false,
             "lastTimePasswordUpdated" = now(), "updatedAt" = now()
         WHERE email = :email`,
        { role: adminRoleId, hash: PASSWORD_HASH, email: EMAIL },
      );
      return;
    }

    await run(
      `INSERT INTO users.users
         (id, "userName", "firstName", "lastName", email, password, "confirmPassword",
          role, "isVerified", "isPasswordExpired", "lastTimePasswordUpdated", "isActive",
          "createdAt", "updatedAt")
       VALUES
         (gen_random_uuid(), 'admin', 'Admin', 'ShopTrove', :email, :hash, :hash,
          :role, true, false, now(), true, now(), now())`,
      { role: adminRoleId, hash: PASSWORD_HASH, email: EMAIL },
    );
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(
      `DELETE FROM users.users WHERE email = :email`,
      { replacements: { email: EMAIL } },
    );
  },
};
