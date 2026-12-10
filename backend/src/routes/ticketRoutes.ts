import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketController from "../controllers/TicketController";
import isCompliant from "../middleware/isCompliant";

const ticketRoutes = express.Router();

ticketRoutes.get("/tickets", isAuth, isCompliant, TicketController.index);

ticketRoutes.get(
  "/tickets/:ticketId",
  isAuth,
  isCompliant,
  TicketController.show
);

ticketRoutes.get(
  "/tickets/u/:uuid",
  isAuth,
  isCompliant,
  TicketController.showFromUUID
);

ticketRoutes.post("/tickets", isAuth, isCompliant, TicketController.store);

ticketRoutes.put(
  "/tickets/:ticketId",
  isAuth,
  isCompliant,
  TicketController.update
);

ticketRoutes.post(
  "/tickets/:ticketId/transfer-request",
  isAuth,
  isCompliant,
  TicketController.requestTransfer
);

ticketRoutes.post(
  "/tickets/:ticketId/pull",
  isAuth,
  isCompliant,
  TicketController.pull
);

ticketRoutes.get(
  "/tickets/:ticketId/pull",
  isAuth,
  isCompliant,
  TicketController.showPull
);

ticketRoutes.post(
  "/tickets/:ticketId/return",
  isAuth,
  isCompliant,
  TicketController.returnPulled
);

ticketRoutes.delete(
  "/tickets/:ticketId",
  isAuth,
  isCompliant,
  TicketController.remove
);

export default ticketRoutes;
