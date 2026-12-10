import { QueryInterface, DataTypes } from "sequelize";

// Linhares: registro de cada "Puxar para mim" (de quem, de qual fila, para
// quem) — e o que permite o botao "Devolver" levar a conversa de volta ao
// atendente anterior. Idempotente para nao quebrar num rebase.
export default {
  up: async (queryInterface: QueryInterface) => {
    const tables = (await queryInterface.showAllTables()).map(t =>
      typeof t === "string" ? t : (t as { tableName: string }).tableName
    );
    if (tables.includes("LinharesTicketPulls")) return;

    await queryInterface.createTable("LinharesTicketPulls", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      ticketId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      fromUserId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      fromQueueId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Queues", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      toUserId: {
        type: DataTypes.INTEGER,
        allowNull: true,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL"
      },
      returnedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("LinharesTicketPulls", ["ticketId"], {
      name: "linhares_ticket_pulls_ticket_id_idx"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("LinharesTicketPulls");
  }
};
