import { and, eq } from "drizzle-orm";

import type { Database } from "../client.js";
import {
  conceptSpaces,
  knowledgeSpaces,
  notes,
  tasks,
  workspaces,
  type Note,
  type Task,
} from "../schema/index.js";

export interface CreateNoteInput {
  knowledgeSpaceId: string;
  conceptId?: string;
  title?: string;
  body: string;
}

export interface CreateTaskInput {
  knowledgeSpaceId: string;
  conceptId?: string;
  title: string;
  description?: string;
}

export class PersonalContentRepository {
  public constructor(private readonly database: Database) {}

  private async ownsSpace(ownerId: string, knowledgeSpaceId: string): Promise<boolean> {
    const [result] = await this.database
      .select({ id: knowledgeSpaces.id })
      .from(knowledgeSpaces)
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(knowledgeSpaces.id, knowledgeSpaceId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    return result !== undefined;
  }

  private async ownsContentTarget(
    ownerId: string,
    knowledgeSpaceId: string,
    conceptId: string | undefined,
  ): Promise<boolean> {
    if (!(await this.ownsSpace(ownerId, knowledgeSpaceId))) return false;
    if (conceptId === undefined) return true;
    const [placement] = await this.database
      .select({ conceptId: conceptSpaces.conceptId })
      .from(conceptSpaces)
      .where(
        and(
          eq(conceptSpaces.knowledgeSpaceId, knowledgeSpaceId),
          eq(conceptSpaces.conceptId, conceptId),
        ),
      )
      .limit(1);
    return placement !== undefined;
  }

  public async listNotes(ownerId: string, knowledgeSpaceId: string): Promise<Note[] | undefined> {
    if (!(await this.ownsSpace(ownerId, knowledgeSpaceId))) return undefined;
    return this.database
      .select()
      .from(notes)
      .where(eq(notes.knowledgeSpaceId, knowledgeSpaceId))
      .orderBy(notes.updatedAt);
  }

  public async createNote(ownerId: string, input: CreateNoteInput): Promise<Note | undefined> {
    if (!(await this.ownsContentTarget(ownerId, input.knowledgeSpaceId, input.conceptId))) {
      return undefined;
    }
    const [note] = await this.database
      .insert(notes)
      .values({ ...input, authorId: ownerId })
      .returning();
    return note;
  }

  public async listTasks(ownerId: string, knowledgeSpaceId: string): Promise<Task[] | undefined> {
    if (!(await this.ownsSpace(ownerId, knowledgeSpaceId))) return undefined;
    return this.database
      .select()
      .from(tasks)
      .where(eq(tasks.knowledgeSpaceId, knowledgeSpaceId))
      .orderBy(tasks.createdAt);
  }

  public async createTask(ownerId: string, input: CreateTaskInput): Promise<Task | undefined> {
    if (!(await this.ownsContentTarget(ownerId, input.knowledgeSpaceId, input.conceptId))) {
      return undefined;
    }
    const [task] = await this.database
      .insert(tasks)
      .values({ ...input, ownerId, generated: false })
      .returning();
    return task;
  }

  public async updateTaskStatus(
    ownerId: string,
    taskId: string,
    status: "TODO" | "IN_PROGRESS" | "COMPLETED" | "CANCELED",
  ): Promise<Task | undefined> {
    const [owned] = await this.database
      .select({ task: tasks })
      .from(tasks)
      .innerJoin(knowledgeSpaces, eq(tasks.knowledgeSpaceId, knowledgeSpaces.id))
      .innerJoin(workspaces, eq(knowledgeSpaces.workspaceId, workspaces.id))
      .where(and(eq(tasks.id, taskId), eq(workspaces.ownerId, ownerId)))
      .limit(1);
    if (owned === undefined) return undefined;
    const [updated] = await this.database
      .update(tasks)
      .set({
        status,
        completedAt: status === "COMPLETED" ? new Date() : null,
        updatedAt: new Date(),
      })
      .where(eq(tasks.id, taskId))
      .returning();
    return updated;
  }
}
