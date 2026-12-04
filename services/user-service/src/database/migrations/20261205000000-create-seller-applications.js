'use strict';

const schema = 'users';
const table = { tableName: 'seller_applications', schema };

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable(
      'seller_applications',
      {
        id: {
          type: Sequelize.UUID,
          defaultValue: Sequelize.UUIDV4,
          allowNull: false,
          primaryKey: true,
        },
        userId: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: { tableName: 'users', schema }, key: 'id' },
          onUpdate: 'CASCADE',
          onDelete: 'CASCADE',
        },
        status: {
          type: Sequelize.ENUM('pending', 'approved', 'rejected', 'cancelled'),
          allowNull: false,
          defaultValue: 'pending',
        },
        storeName: { type: Sequelize.STRING(80), allowNull: false },
        phone: { type: Sequelize.STRING(20), allowNull: false },
        description: { type: Sequelize.TEXT, allowNull: false },
        reviewedBy: { type: Sequelize.UUID, allowNull: true },
        reviewNote: { type: Sequelize.TEXT, allowNull: true },
        submittedAt: { type: Sequelize.DATE, allowNull: false },
        reviewedAt: { type: Sequelize.DATE, allowNull: true },
        createdAt: { type: Sequelize.DATE, allowNull: false },
        updatedAt: { type: Sequelize.DATE, allowNull: false },
      },
      { schema },
    );

    // The database itself guarantees one open application per user.
    await queryInterface.addIndex(table, ['userId'], {
      name: 'seller_applications_one_pending_per_user',
      unique: true,
      where: { status: 'pending' },
    });
    await queryInterface.addIndex(table, ['status', 'submittedAt'], {
      name: 'seller_applications_status_submitted',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable(table);
    await queryInterface.sequelize.query(
      `DROP TYPE IF EXISTS "${schema}"."enum_seller_applications_status"`,
    );
  },
};
