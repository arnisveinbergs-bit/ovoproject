import { z } from 'zod';
import { AssignmentSchema } from './assignment.js';
import { CalendarSchema } from './calendar.js';
import { CustomFieldDefinitionSchema } from './custom.js';
import { ProjectPropertiesSchema } from './project.js';
import { RelationSchema } from './relation.js';
import { ResourceSchema } from './resource.js';
import { TaskSchema } from './task.js';
import { ViewSettingsSchema } from './view.js';

export const DOCUMENT_FORMAT_VERSION = 1;

export const SourceFormatSchema = z.enum(['mpp', 'mpt', 'mspdi', 'mpx', 'ovoproj', 'new']);
export type SourceFormat = z.infer<typeof SourceFormatSchema>;

/**
 * The whole plan: a project file as one JSON-serialisable value. This is both the in-memory
 * model and the `.ovoproj` native format. The Java file bridge produces exactly this shape.
 */
export const ProjectDocumentSchema = z.object({
  formatVersion: z.literal(DOCUMENT_FORMAT_VERSION).default(DOCUMENT_FORMAT_VERSION),
  source: z
    .object({
      format: SourceFormatSchema.default('new'),
      path: z.string().nullable().default(null),
    })
    .default({ format: 'new', path: null }),
  project: ProjectPropertiesSchema.default(() => ProjectPropertiesSchema.parse({})),
  /** Tasks in row order (MS Project ID order). The project summary task (uid 0) is included. */
  tasks: z.array(TaskSchema).default([]),
  relations: z.array(RelationSchema).default([]),
  resources: z.array(ResourceSchema).default([]),
  assignments: z.array(AssignmentSchema).default([]),
  calendars: z.array(CalendarSchema).default([]),
  customFields: z.array(CustomFieldDefinitionSchema).default([]),
  /** OvoProject view state (columns, filter, zoom…); not part of the MS Project model. */
  views: ViewSettingsSchema.default(() => ViewSettingsSchema.parse({})),
});
export type ProjectDocument = z.infer<typeof ProjectDocumentSchema>;
export type ProjectDocumentInput = z.input<typeof ProjectDocumentSchema>;

/** Parse untrusted JSON (a file, the bridge output) into a document, filling defaults. */
export const parseProjectDocument = (value: unknown): ProjectDocument =>
  ProjectDocumentSchema.parse(value);

export const emptyProjectDocument = (): ProjectDocument => ProjectDocumentSchema.parse({});
