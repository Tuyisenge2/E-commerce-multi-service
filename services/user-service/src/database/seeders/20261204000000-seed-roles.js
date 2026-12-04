'use strict';

/**
 * Seeds the three roles the app depends on (sign-up assigns BUYER, sellers
 * and admins need theirs). Safe to run more than once: a role that already
 * exists is left alone, so this never creates duplicates.
 *
 * Run: npx sequelize-cli db:seed --seed 20261204000000-seed-roles.js
 */
const ROLES = ['ADMIN', 'SELLER', 'BUYER'];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(
      `INSERT INTO users.roles (id, "roleName", "createdAt", "updatedAt")
       SELECT gen_random_uuid(), name, now(), now()
       FROM unnest(ARRAY[:roles]::varchar[]) AS name
       WHERE NOT EXISTS (
         SELECT 1 FROM users.roles r WHERE r."roleName" = name
       )`,
      { replacements: { roles: ROLES } },
    );
  },

  async down(queryInterface) {
    // Only removes roles no user is assigned to, so undoing can't break accounts.
    await queryInterface.sequelize.query(
      `DELETE FROM users.roles r
       WHERE r."roleName" IN (:roles)
         AND NOT EXISTS (SELECT 1 FROM users.users u WHERE u.role = r.id)`,
      { replacements: { roles: ROLES } },
    );
  },
};
