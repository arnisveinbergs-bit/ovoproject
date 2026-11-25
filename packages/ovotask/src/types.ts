/** Shapes of the OvoTask REST API (`/api/v1`), limited to what the integration uses. */

export interface OvoTaskConfig {
  /** Server origin, e.g. "https://ovotask.upesavots.eu" or "http://localhost:4000". */
  baseUrl: string;
  /** Personal API token (`ovk_…`) or a JWT access token. */
  token: string;
  orgId: string;
}

export interface OtUser {
  id: string;
  name: string;
  email: string | null;
}

export interface OtOrg {
  id: string;
  name: string;
  slug: string;
  myRole: string;
}

export interface OtTeam {
  id: string;
  name: string;
}

export interface OtProject {
  id: string;
  name: string;
  teamId: string;
  archived: boolean;
  isTemplate: boolean;
}

export interface OtSection {
  id: string;
  name: string;
  position: string;
}

export interface OtDependency {
  id: string;
  blockerTaskId: string;
  blockedTaskId: string;
  lagDays: number;
  type: 'finish_to_start';
}

export interface OtFieldValue {
  fieldId: string;
  type: string;
  value: unknown;
}

/** Tiptap document; the integration only reads/writes plain paragraphs. */
export interface RichTextDoc {
  type: 'doc';
  content?: { type: string; content?: { type: string; text?: string }[]; text?: string }[];
}

export interface OtTask {
  id: string;
  number: number;
  title: string;
  startAt: string | null;
  dueAt: string | null;
  dueHasTime: boolean;
  completed: boolean;
  completedAt: string | null;
  kind: 'task' | 'milestone' | 'approval';
  priority: 'none' | 'low' | 'medium' | 'high' | 'urgent';
  parentTaskId: string | null;
  rootTaskId: string | null;
  assignee: OtUser | null;
  collaborators: OtUser[];
  description?: RichTextDoc | null;
  fieldValues: OtFieldValue[];
  dependencies?: { blockedBy: OtDependency[]; blocking: OtDependency[] };
  projects: { projectId: string; sectionId: string | null }[];
  subtaskCount?: number;
  positionInParent?: number | null;
  version: number;
  updatedAt: string;
}

export interface OtCustomField {
  id: string;
  name: string;
  type:
    | 'text'
    | 'number'
    | 'single_select'
    | 'multi_select'
    | 'date'
    | 'person'
    | 'checkbox'
    | 'url'
    | 'currency';
  isGlobal: boolean;
}

export interface OtCreateTask {
  id?: string;
  title: string;
  description?: RichTextDoc | null;
  projects?: { projectId: string; sectionId?: string }[];
  parentTaskId?: string | null;
  assigneeId?: string | null;
  collaboratorIds?: string[];
  startAt?: string | null;
  dueAt?: string | null;
  dueHasTime?: boolean;
  kind?: 'task' | 'milestone' | 'approval';
  priority?: 'none' | 'low' | 'medium' | 'high' | 'urgent';
}

export interface OtUpdateTask {
  title?: string;
  description?: RichTextDoc | null;
  assigneeId?: string | null;
  startAt?: string | null;
  dueAt?: string | null;
  dueHasTime?: boolean;
  completed?: boolean;
  kind?: 'task' | 'milestone' | 'approval';
  parentTaskId?: string | null;
  priority?: 'none' | 'low' | 'medium' | 'high' | 'urgent';
}

export class OvoTaskApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'OvoTaskApiError';
  }
}
