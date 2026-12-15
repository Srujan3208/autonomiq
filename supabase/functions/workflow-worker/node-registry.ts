// AUTONOMIQ strict node registry.
// Rule: a node either resolves to a known, enabled kind or the run fails with a clear
// error BEFORE any node executes. Nothing silently passes through.

export type NodeKind = "trigger" | "condition" | "transform" | "database" | "agent" | "integration" | "document" | "wait" | "code";

export type RegistryNode = {
  id: string | number;
  type?: string;
  data?: Record<string, any>;
};

// Exact-match aliases only. No substring matching ("wait" must never match "ai").
const KIND_ALIASES: Record<string, NodeKind> = {
  trigger: "trigger", manual: "trigger", webhook: "trigger", schedule: "trigger",
  condition: "condition", if: "condition",
  transform: "transform", set: "transform", mapping: "transform",
  database: "database",
  agent: "agent", ai: "agent", ai_agent: "agent", "ai-agent": "agent",
  integration: "integration", document: "document", "document.generate": "document", code: "code", script: "code",
  wait: "wait", delay: "wait",
};

// Recognised but deliberately disabled until allowlists / sandboxing exist.
const DISABLED_ALIASES = new Set(["http", "http_request"]);

export const CONDITION_OPERATORS = ["equals", "not_equals", "contains", "greater_than", "less_than"] as const;

export const SUPPORTED_NODE_TYPES = [...Object.keys(KIND_ALIASES)].sort();

export class NodeValidationError extends Error {
  readonly issues: string[];
  constructor(issues: string[]) {
    super("Workflow validation failed: " + issues.join("; "));
    this.name = "NodeValidationError";
    this.issues = issues;
  }
}

/** Same precedence the worker always used: icon, then category, then type. */
export function rawNodeType(node: RegistryNode): string {
  const d = node.data || {};
  const category = String(d.category || "").trim().toLowerCase();
  const icon = String(d.icon || "").trim().toLowerCase();
  const aliases: Record<string, string> = {
    "ai agent": "agent",
    "ai-agent": "agent",
    logic: "condition",
    developers: "code",
    data: "database",
    trigger: "trigger",
    integration: "integration",
  };
  if (category) {
    const normalized = aliases[category] || category;
    // Resolve visual category labels to deterministic backend kinds.
    if (category === "integration" && icon === "http") return "http";
    if (category === "integration" && icon === "webhook") return "trigger";
    return normalized;
  }
  return String(node.type || d.icon || "").trim().toLowerCase();
}

export type Resolution =
  | { ok: true; kind: NodeKind; key: string }
  | { ok: false; reason: string };

export function resolveNode(node: RegistryNode): Resolution {
  const key = rawNodeType(node);
  const id = String(node.id);
  if (!key) return { ok: false, reason: `Node "${id}" has no type` };
  if (DISABLED_ALIASES.has(key)) {
    return { ok: false, reason: `Node "${id}" (${key}) is disabled until connector allowlists and sandboxing are configured` };
  }
  const kind = KIND_ALIASES[key];
  if (!kind) {
    return { ok: false, reason: `Node "${id}" has unsupported type "${key}" (supported: ${SUPPORTED_NODE_TYPES.join(", ")})` };
  }
  return { ok: true, kind, key };
}

/** Pre-flight: validate EVERY node before the first one runs. Throws NodeValidationError. */
export function validateNodes(nodes: RegistryNode[]): void {
  const issues: string[] = [];
  for (const node of nodes) {
    const r = resolveNode(node);
    if (!r.ok) { issues.push(r.reason); continue; }
    const cfg = node.data?.config || {};
    const id = String(node.id);
    if (r.kind === "integration") {
      const action = String(cfg.action || "");
      const allowed = ["gmail.send","gmail.search","gmail.get","gmail.reply","gmail.digest","sheets.append","drive.search","drive.upload","calendar.list","calendar.create","youtube.search","youtube.comment","chat.postMessage","issues.create","mail.send","outlook.search","outlook.get","outlook.reply","outlook.calendar.list","outlook.calendar.create","onedrive.search","onedrive.upload","whatsapp.send","whatsapp.sendMedia","telegram.sendMessage","telegram.sendPhoto","telegram.sendDocument","discord.sendMessage","twilio.sendSms","web.search","browser.open","browser.inspect"];
      if (!cfg.integrationId) issues.push(`Node "${id}" (integration) requires integrationId`);
      if (!allowed.includes(action)) issues.push(`Node "${id}" (integration) action is not allowlisted`);
    }
    if (r.kind === "code") {
      const source = cfg.code ?? cfg.source;
      if (typeof source !== "string" || !source.trim() || source.length > 32768) issues.push(`Node "${id}" (code) requires source code up to 32 KB`);
    }
    if (r.kind === "agent" && !(node.data?.agentId || cfg.agentId || (typeof cfg.systemPrompt === "string" && cfg.systemPrompt.trim()))) {
      issues.push(`Node "${id}" (agent) requires an active agent or a built-in systemPrompt`);
    }
    if (r.kind === "document") {
      if (!(["pdf","docx","xlsx","pptx"].includes(String(cfg.format || "").toLowerCase()))) issues.push(`Node "${id}" (document) format must be pdf, docx, xlsx or pptx`);
      if (String(cfg.format || "").toLowerCase() === "xlsx" && (!Array.isArray(cfg.columns) || !Array.isArray(cfg.rows))) issues.push(`Node "${id}" (document) XLSX requires columns and rows arrays`);
      if (String(cfg.format || "").toLowerCase() === "pptx" && !Array.isArray(cfg.slides)) issues.push(`Node "${id}" (document) PPTX requires a slides array`);
      if (!String(cfg.title || "").trim()) issues.push(`Node "${id}" (document) requires a title`);
    }
    if (r.kind === "condition") {
      const op = cfg.operator ?? "equals";
      if (!(CONDITION_OPERATORS as readonly string[]).includes(op)) {
        issues.push(`Node "${id}" (condition) has unsupported operator "${String(op)}" (supported: ${CONDITION_OPERATORS.join(", ")})`);
      }
    }
    if ((r.kind === "transform" || r.kind === "database") && cfg.mapping !== undefined &&
        (typeof cfg.mapping !== "object" || cfg.mapping === null || Array.isArray(cfg.mapping))) {
      issues.push(`Node "${id}" (${r.kind}) mapping must be an object`);
    }
    if(r.kind==="transform"&&cfg.operation!==undefined){
      const operation=String(cfg.operation).toLowerCase();
      if(!["map","filter","split","merge","sort","unique","aggregate","template","parse_json","stringify_json"].includes(operation))issues.push(`Node "${id}" transform operation is unsupported`);
      if(["filter","sort","unique","aggregate"].includes(operation)&&!String(cfg.path||""))issues.push(`Node "${id}" transform ${operation} requires a path`);
      if(operation==="filter"&&!(CONDITION_OPERATORS as readonly string[]).includes(String(cfg.operator||"equals")))issues.push(`Node "${id}" filter operator is unsupported`);
      if(operation==="aggregate"&&!["count","sum","avg","min","max","groupBy"].includes(String(cfg.aggregate||"count")))issues.push(`Node "${id}" aggregate operation is unsupported`);
      if(operation==="template"&&typeof cfg.template!=="string")issues.push(`Node "${id}" template transform requires a template string`);
    }
    if(r.kind==="wait"){
      const seconds=Number(cfg.seconds);
      if(!Number.isInteger(seconds)||seconds<1||seconds>2592000)issues.push(`Node "${id}" wait seconds must be an integer between 1 and 2592000`);
    }
    if(r.kind==="database"&&cfg.operation!==undefined){
      const operation=String(cfg.operation).toLowerCase();
      if(!["select","insert","update","delete"].includes(operation))issues.push(`Node "${id}" database operation must be select, insert, update or delete`);
      if(!/^[a-z][a-z0-9_-]{0,62}$/.test(String(cfg.collection||"")))issues.push(`Node "${id}" database requires a valid collection name`);
      if(cfg.filters!==undefined&&(typeof cfg.filters!=="object"||cfg.filters===null||Array.isArray(cfg.filters)))issues.push(`Node "${id}" database filters must be an object`);
      if(["insert","update"].includes(operation)&&!(cfg.data&&typeof cfg.data==="object"&&!Array.isArray(cfg.data))&&!(Array.isArray(cfg.records)))issues.push(`Node "${id}" database ${operation} requires data or records`);
      if(["update","delete"].includes(operation)&&!cfg.id&&!(cfg.filters&&Object.keys(cfg.filters).length))issues.push(`Node "${id}" database ${operation} requires an id or filters`);
    }
  }
  if (issues.length) throw new NodeValidationError(issues);
}

const getPath = (input: any, path: string) => path.split(".").reduce((v: any, k: string) => v?.[k], input);

export function evalCondition(cfg: Record<string, any>, input: any): boolean {
  const actual = getPath(input, String(cfg.path || "value"));
  const expected = cfg.value;
  switch (cfg.operator ?? "equals") {
    case "equals": return actual === expected;
    case "not_equals": return actual !== expected;
    case "contains": return String(actual ?? "").includes(String(expected ?? ""));
    case "greater_than": return Number(actual) > Number(expected);
    case "less_than": return Number(actual) < Number(expected);
    default: throw new Error(`Unsupported condition operator "${String(cfg.operator)}"`);
  }
}

export function applyMapping(cfg: Record<string, any>, input: any): any {
  const operation=String(cfg.operation||"map").toLowerCase();
  if(operation==="map"){
    const mapping=cfg.mapping&&typeof cfg.mapping==="object"?cfg.mapping:{};
    const output:Record<string,unknown>={};
    for(const [key,value] of Object.entries(mapping)){
      output[key]=typeof value==="string"&&value.startsWith("$.")?getPath(input,value.slice(2)):value;
    }
    return Object.keys(output).length?output:input;
  }
  if(operation==="filter"){
    if(!Array.isArray(input))throw new Error("Filter transform requires an array input");
    const path=String(cfg.path||"value"),operator=String(cfg.operator||"equals");
    if(!(CONDITION_OPERATORS as readonly string[]).includes(operator))throw new Error("Filter transform operator is unsupported");
    return input.filter(item=>evalCondition({path,operator,value:cfg.value},item)).slice(0,10000);
  }
  if(operation==="split"){
    const source=cfg.path?getPath(input,String(cfg.path)):input;
    if(Array.isArray(source))return source.slice(0,10000);
    if(typeof source==="string"){
      const delimiter=String(cfg.delimiter??"\\n");
      if(!delimiter)throw new Error("Split transform delimiter cannot be empty");
      return source.split(delimiter).slice(0,10000);
    }
    throw new Error("Split transform requires an array or string input");
  }
  if(operation==="merge"){
    const values=Array.isArray(input)?input:(input&&typeof input==="object"?Object.values(input):[input]);
    const mode=String(cfg.mode||"object");
    if(mode==="array")return values;
    const merged:Record<string,any>={};
    for(const value of values){
      if(value&&typeof value==="object"&&!Array.isArray(value))Object.assign(merged,value);
      else if(cfg.wrapScalars===true)merged["value_"+Object.keys(merged).length]=value;
    }
    return merged;
  }
  if(operation==="sort"){
    if(!Array.isArray(input))throw new Error("Sort transform requires an array input");
    const path=String(cfg.path||"value"),direction=String(cfg.direction||"asc")==="desc"?-1:1;
    return [...input].sort((a,b)=>{
      const av=getPath(a,path),bv=getPath(b,path);
      if(av===bv)return 0;
      if(av==null)return -1*direction;if(bv==null)return 1*direction;
      if(typeof av==="number"&&typeof bv==="number")return (av-bv)*direction;
      return String(av).localeCompare(String(bv),undefined,{numeric:true,sensitivity:"base"})*direction;
    }).slice(0,10000);
  }
  if(operation==="unique"){
    if(!Array.isArray(input))throw new Error("Unique transform requires an array input");
    const path=String(cfg.path||"");
    const seen=new Set<string>(),out:any[]=[];
    for(const item of input){
      const value=path?getPath(item,path):item;
      const key=JSON.stringify(value)??String(value);
      if(!seen.has(key)){seen.add(key);out.push(item);}
      if(out.length>=10000)break;
    }
    return out;
  }
  if(operation==="aggregate"){
    if(!Array.isArray(input))throw new Error("Aggregate transform requires an array input");
    const aggregate=String(cfg.aggregate||"count"),path=String(cfg.path||"value");
    if(aggregate==="count")return {count:input.length};
    if(aggregate==="groupBy"){
      const groups:Record<string,any[]>={};
      for(const item of input){const key=String(getPath(item,path)??"null");(groups[key]??=[]).push(item);}
      return groups;
    }
    const values=input.map(item=>Number(getPath(item,path))).filter(Number.isFinite);
    if(!values.length)return {value:null,count:0};
    if(aggregate==="sum")return {value:values.reduce((a,b)=>a+b,0),count:values.length};
    if(aggregate==="avg")return {value:values.reduce((a,b)=>a+b,0)/values.length,count:values.length};
    if(aggregate==="min")return {value:Math.min(...values),count:values.length};
    if(aggregate==="max")return {value:Math.max(...values),count:values.length};
    throw new Error("Aggregate operation must be count, sum, avg, min, max or groupBy");
  }
  if(operation==="template"){
    const template=String(cfg.template??"");
    if(template.length>50000)throw new Error("Template transform is limited to 50 KB");
    return template.replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g,(_match,path)=>{const value=getPath(input,path);return value==null?"":typeof value==="string"?value:JSON.stringify(value);});
  }
  if(operation==="parse_json"){
    const source=cfg.path?getPath(input,String(cfg.path)):input;
    if(typeof source!=="string"||source.length>1000000)throw new Error("Parse JSON transform requires a string up to 1 MB");
    return JSON.parse(source);
  }
  if(operation==="stringify_json")return JSON.stringify(input,null,Number(cfg.indent??2));
  throw new Error("Unsupported transform operation: "+operation);
}
