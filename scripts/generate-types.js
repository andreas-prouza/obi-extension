// Generates TypeScript types from the JSON schemas of the project files, so the schema is the only description of a file.
//   npm run generate:types      writes the files (npm run check:repo fails if one is outdated)
// Supports what the schemas use: type, properties, required, items and description. An object with the key
// "x-type-name" becomes an interface of that name; one without properties is a Record<string, unknown>.

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const GENERATED = [
  { schema: 'asserts/schemas/compile-list.schema.json', types: 'src/shared/CompileList.ts' }
];


function generate(schema_file) {
  const interfaces = [];

  const type_of = (schema, where) => {
    switch (schema.type) {
      case 'string':
      case 'boolean':
        return schema.type;
      case 'integer':
      case 'number':
        return 'number';
      case 'array':
        return `${type_of(schema.items, `${where}[]`)}[]`;
      case 'object':
        return schema.properties ? add_interface(schema, where) : 'Record<string, unknown>';
      default:
        throw new Error(`${schema_file}: ${where}: type '${schema.type}' is not supported by scripts/generate-types.js`);
    }
  };

  const add_interface = (schema, where) => {
    const name = schema['x-type-name'];
    if (!name)
      throw new Error(`${schema_file}: ${where} needs an "x-type-name"`);
    const entry = { name, text: '' };
    interfaces.push(entry);
    const required = new Set(schema.required ?? []);
    const fields = Object.entries(schema.properties).flatMap(([key, value]) => [
      ...(value.description ? [`  /** ${value.description.replaceAll('*/', '* /')} */`] : []),
      `  ${/^\w+$/.test(key) ? key : `'${key}'`}${required.has(key) ? '' : '?'}: ${type_of(value, `${where}.${key}`)};`
    ]);
    const description = schema.description ? `/** ${schema.description.replaceAll('*/', '* /')} */\n` : '';
    // Other tools and newer versions may write more keys: the schemas allow them
    const more = schema.additionalProperties === false ? '' : '  [key: string]: unknown;\n';
    entry.text = `${description}export interface ${name} {\n${fields.join('\n')}\n${more}}\n`;
    return name;
  };

  add_interface(JSON.parse(fs.readFileSync(path.join(ROOT, schema_file), 'utf8')), 'root');
  return `// Generated from ${schema_file} (npm run generate:types): change the schema, not this file.\n\n\n${interfaces.map(entry => entry.text).join('\n\n')}`;
}


/** Generated files that don't match their schema */
function outdated_types() {
  return GENERATED.filter(({ schema, types }) => {
    const file = path.join(ROOT, types);
    return !fs.existsSync(file) || fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== generate(schema);
  }).map(({ types }) => types);
}

module.exports = { outdated_types };


if (require.main === module) {
  for (const { schema, types } of GENERATED) {
    fs.writeFileSync(path.join(ROOT, types), generate(schema));
    console.log(`${schema} → ${types}`);
  }
}
