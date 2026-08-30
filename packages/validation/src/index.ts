import { z } from "zod";

export const identifierSchema = z.uuid();
export const confidenceSchema = z.number().min(0).max(1);
