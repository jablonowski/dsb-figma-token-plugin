// =============================================================================
// DSB — Export Tokens · Figma Plugin
// Reads all local variable collections (01 / Options, 02 / Decisions,
// 03 / Components) and exports them as a Style-Dictionary-compatible
// tokens.json, matching the three-tier architecture in design-tokens/tokens/tokens.json
// =============================================================================

figma.showUI(__html__, { width: 420, height: 280, title: 'DSB — Export Tokens' });

figma.ui.onmessage = function (msg) {
  if (msg.type === 'run') {
    try {
      const json = buildTokensJson();
      figma.ui.postMessage({ type: 'done', json: JSON.stringify(json, null, 2) });
    } catch (err) {
      figma.ui.postMessage({ type: 'error', message: String(err) });
    }
  }
  if (msg.type === 'close') {
    figma.closePlugin();
  }
};

// ─── Main builder ─────────────────────────────────────────────────────────────

function buildTokensJson() {
  const collections = figma.variables.getLocalVariableCollections();
  const variables   = figma.variables.getLocalVariables();

  // id → variable (for resolving aliases)
  var varById = {};
  for (var i = 0; i < variables.length; i++) {
    varById[variables[i].id] = variables[i];
  }

  // id → collection (for resolving aliases)
  var collById = {};
  for (var ci = 0; ci < collections.length; ci++) {
    collById[collections[ci].id] = collections[ci];
  }

  var result = {};

  for (var vi = 0; vi < variables.length; vi++) {
    var v = variables[vi];
    var coll = collById[v.variableCollectionId];
    if (!coll) continue;

    var modeId = coll.modes[0].modeId;
    var rawValue = v.valuesByMode[modeId];

    var jsonPath = figmaNameToJsonPath(v.name, coll.name);
    if (!jsonPath) continue;

    var jsonValue;
    if (isAlias(rawValue)) {
      var refVar  = varById[rawValue.id];
      var refColl = collById[refVar.variableCollectionId];
      var refPath = figmaNameToJsonPath(refVar.name, refColl.name);
      jsonValue = '{' + refPath + '}';
    } else {
      jsonValue = convertValue(rawValue, v.resolvedType, jsonPath);
    }

    setNestedValue(result, jsonPath, { value: jsonValue });
  }

  return result;
}

// ─── Path transformation ──────────────────────────────────────────────────────

/**
 * Converts a Figma variable name + collection name into the dot-notation
 * JSON path used by the Style Dictionary tokens.json.
 *
 * Figma collections:
 *   "01 / Options"   → options/color/neutral/900  → color.options.neutral.900
 *   "02 / Decisions" → decisions/font-size/md     → decisions.font.size.md
 *   "03 / Components"→ component/button/border-radius → component.button.borderRadius
 */
function figmaNameToJsonPath(name, collectionName) {
  var parts = name.split('/');

  if (/01|options/i.test(collectionName)) {
    return transformOptionsPath(parts);
  }
  if (/02|decisions/i.test(collectionName)) {
    return transformDecisionsPath(parts);
  }
  if (/03|components/i.test(collectionName)) {
    return transformComponentPath(parts);
  }

  // Fallback: join with dots, camelCase each segment
  return parts.map(kebabToCamel).join('.');
}

function transformOptionsPath(parts) {
  // parts: ['options', category, ...rest]
  if (parts[0] !== 'options' || parts.length < 2) return parts.join('.');

  var category = parts[1];
  var rest = parts.slice(2);

  switch (category) {
    case 'color':         return 'color.options.'        + rest.join('.');
    case 'border-width':  return 'border.width.options.'  + rest.join('.');
    case 'border-radius': return 'border.radius.options.' + rest.join('.');
    case 'font-size':     return 'font.size.options.'     + rest.join('.');
    case 'font-weight':   return 'font.weight.options.'   + rest.join('.');
    case 'opacity':       return 'opacity.options.'       + rest.join('.');
    case 'z-index':       return 'z.options.'             + rest.join('.');
    case 'duration':      return 'duration.options.'      + rest.join('.');
    case 'easing':        return 'easing.options.'        + rest.join('.');
    case 'shadow':        return 'shadow.options.'        + rest.join('.');
    default:              return parts.join('.');
  }
}

function transformDecisionsPath(parts) {
  // parts: ['decisions', category, ...rest]
  if (parts[0] !== 'decisions' || parts.length < 2) return parts.join('.');

  var category = parts[1];
  var rest = parts.slice(2).map(kebabToCamel);

  switch (category) {
    case 'color':         return 'decisions.color.'        + rest.join('.');
    case 'font-size':     return 'decisions.font.size.'    + rest.join('.');
    case 'font-weight':   return 'decisions.font.weight.'  + rest.join('.');
    case 'border-width':  return 'decisions.border.width.' + rest.join('.');
    case 'border-radius': return 'decisions.border.radius.'+ rest.join('.');
    case 'opacity':       return 'decisions.opacity.'      + rest.join('.');
    case 'z-index':       return 'decisions.zIndex.'       + rest.join('.');
    case 'motion':        return 'decisions.motion.'       + rest.join('.');
    case 'shadow':        return 'decisions.shadow.'       + rest.join('.');
    default:              return ['decisions', category].concat(rest).join('.');
  }
}

function transformComponentPath(parts) {
  // parts: ['component', componentName, ...property]
  if (parts[0] !== 'component' || parts.length < 2) return parts.join('.');

  // Apply known structural renames before camelCasing
  var joined = parts.join('/');

  // component/modal/close/* → component/modal/closeButton/*
  joined = joined.replace(/^component\/modal\/close\//, 'component/modal/closeButton/');

  // component/table/row/hover → component/table/row/hoverBackground
  joined = joined.replace(/^component\/table\/row\/hover$/, 'component/table/row/hoverBackground');

  return joined.split('/').map(kebabToCamel).join('.');
}

// ─── Value conversion ─────────────────────────────────────────────────────────

function isAlias(value) {
  return value !== null &&
    typeof value === 'object' &&
    value.type === 'VARIABLE_ALIAS';
}

function convertValue(value, resolvedType, jsonPath) {
  if (resolvedType === 'COLOR') {
    return colorToString(value);
  }
  if (resolvedType === 'FLOAT') {
    return floatToString(value, jsonPath);
  }
  // STRING, BOOLEAN — always return as string
  return String(value);
}

function colorToString(c) {
  var r = Math.round(c.r * 255);
  var g = Math.round(c.g * 255);
  var b = Math.round(c.b * 255);
  var a = (c.a !== undefined) ? c.a : 1;

  if (Math.abs(a - 1) < 0.001) {
    return '#' + hex2(r) + hex2(g) + hex2(b);
  }
  // Round alpha to 2 decimal places to avoid floating-point noise
  var aRounded = Math.round(a * 100) / 100;
  return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + aRounded + ')';
}

function hex2(n) {
  return n.toString(16).padStart(2, '0');
}

function floatToString(value, jsonPath) {
  // Border radius: append px, but 9999 (full) → 50%
  if (/border\.radius|border-radius/i.test(jsonPath)) {
    if (value >= 9000) return '50%';
    return value + 'px';
  }
  // Border width: append px
  if (/border\.width|border-width/i.test(jsonPath)) {
    return value + 'px';
  }
  // Font size: append px
  if (/font\.size|font-size/i.test(jsonPath)) {
    return value + 'px';
  }
  // Font weight: string (no unit)
  if (/font\.weight|font-weight/i.test(jsonPath)) {
    return String(value);
  }
  // Duration: stored as ms in Figma (100, 120, 200) → convert to seconds string
  if (/duration/i.test(jsonPath)) {
    return (value / 1000) + 's';
  }
  // Opacity, z-index: string representation
  if (/opacity|zIndex|z-index/i.test(jsonPath)) {
    return String(value);
  }
  // Default: return string representation
  return String(value);
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function kebabToCamel(str) {
  return str.replace(/-([a-z0-9])/g, function (_, ch) { return ch.toUpperCase(); });
}

/**
 * Sets a value at a dot-notation path in a nested object,
 * creating intermediate objects as needed.
 */
function setNestedValue(obj, path, value) {
  var keys = path.split('.');
  var cur  = obj;
  for (var i = 0; i < keys.length - 1; i++) {
    var k = keys[i];
    if (typeof cur[k] !== 'object' || cur[k] === null) {
      cur[k] = {};
    }
    cur = cur[k];
  }
  cur[keys[keys.length - 1]] = value;
}
