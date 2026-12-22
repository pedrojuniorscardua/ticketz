const rules = {
  user: {
    static: []
  },

  // Linhares: ve as conversas dos colegas, sem mais nada do admin
  supervisor: {
    static: ["tickets-manager:showall"]
  },

  admin: {
    static: [
      //"dashboard:view",
      "drawer-admin-items:view",
      "tickets-manager:showall",
      "user-modal:editProfile",
      "user-modal:editQueues",
      "ticket-options:deleteTicket",
      "contacts-page:deleteContact",
      "connections-page:actionButtons",
      "connections-page:addConnection",
      "connections-page:editOrDeleteConnection"
    ]
  }
};

export default rules;
