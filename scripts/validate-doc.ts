/**
 * Validate a JSON file (e.g. file bridge output) against the core document schema.
 * Usage: pnpm exec tsx scripts/validate-doc.ts <file.json>
 */
import { readFileSync } from 'node:fs';
import { parseProjectDocument, ProjectDocumentSchema } from '../packages/core/src/index.ts';

const file = process.argv[2];
if (!file) {
  console.error('usage: validate-doc.ts <file.json>');
  process.exit(2);
}
const json = JSON.parse(readFileSync(file, 'utf8'));
const result = ProjectDocumentSchema.safeParse(json);
if (!result.success) {
  console.error('INVALID document:');
  for (const issue of result.error.issues.slice(0, 40)) {
    console.error(`  ${issue.path.join('.')}: ${issue.message}`);
  }
  if (result.error.issues.length > 40) console.error(`  ... +${result.error.issues.length - 40} more`);
  process.exit(1);
}
const doc = parseProjectDocument(json);
const named = doc.tasks.filter((t) => !t.blank && t.outlineLevel > 0);
console.log(
  `VALID: ${doc.tasks.length} task rows (${named.length} named), ${doc.relations.length} relations, ` +
    `${doc.resources.length} resources, ${doc.assignments.length} assignments, ${doc.calendars.length} calendars, ` +
    `${doc.customFields.length} custom field definitions`,
);
