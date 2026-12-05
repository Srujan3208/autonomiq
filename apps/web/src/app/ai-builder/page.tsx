"use client";

import { FormEvent, KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import {
  Activity, ArrowDown, Bot, Check, CheckCircle2, ChevronDown, ChevronRight,
  CircleHelp, Clock3, Globe2, Layers3, LayoutDashboard, Loader2, Menu,
  Mail, MessageSquare, Moon, MoreHorizontal, PanelLeftClose, Plus, Search, Send,
  ShieldCheck, Sparkles, Sun, Workflow, Zap, LogOut, Trash2, Mic, MicOff, FileText, FileDown
} from "lucide-react";

type PlanStep = { id?: string; title?: string; description?: string; kind?: string; status?: string };
type PlanResult = {
  title?: string; summary?: string; steps?: PlanStep[];
  integrations?: { name: string; reason?: string; connected?: boolean }[];
  questions?: string[]; workflow?: { nodes?: unknown[]; edges?: unknown[] }; emailDraft?: { to: string; subject: string; body: string; schedule: string; date?: string; time: string; timezone: string; attachments?: { fileName?: string; mimeType?: string }[] }; status?: string; draftId?: string; planId?: string; accepted?: boolean; activated?: boolean; workflowId?: string; runId?: string; jobId?: string;
};
type ChatConversation = { id: string; title: string; updated_at: string };
type StoredMessage = { id: string; role: "user" | "assistant"; content?: { text?: string; plan?: PlanResult }; created_at: string };
type WorkflowNodePreview = { id?: string; type?: string; data?: { title?: string; subtitle?: string; category?: string } };
type WorkflowNodeConfig = { data?: { category?: string; config?: { action?: string; trigger?: string; payload?: Record<string, unknown>; timezone?: string; cron?: string; once?: boolean; run_at?: string; format?: string; title?: string; fileName?: string } } };
type BuilderRequirement = { type?: string; message?: string; reason?: string; provider?: string; integration?: string; action?: string; field?: string; fieldType?: string; label?: string; placeholder?: string; required?: boolean; options?: string[]; missing?: string[]; helpUrl?: string }; 
function requirementDetail(item: BuilderRequirement) {
  const rawMessage = typeof item === "string" ? item : item.message || item.reason || "";
  if (/approval.?gated|requires? approval|please approve.*(?:send|action)/i.test(String(rawMessage))) return "Your Gmail connection is active. This workflow only needs your approval before sending the email.";
  if (item.type === "integration_input" && item.action === "gmail.send" && item.missing?.length) {
    const labels: Record<string,string> = { to: "recipient email address", subject: "email subject", body: "email body" };
    return "Gmail send requires: " + item.missing.map(key => labels[String(key)] || String(key)).join(", ") + ".";
  }
  if (item.type === "approval") return item.message || "This workflow includes an external action. Review the draft and approve it before anything is sent.";
  if (["integration","integration_permission","model_provider"].includes(String(item.type))) return item.message || (item.field ? `Grant the ${item.field} permission in the provider connection.` : "Connect this provider in Integrations and grant the listed permissions.");
  return item.message || item.reason || (item.field ? `Provide the ${item.field} value to continue.` : "Provide the requested information to continue.");
}
type Message = { id: string | number; role: "user" | "assistant"; text: string; time: string; plan?: PlanResult; error?: boolean; jobId?: string; requirements?: BuilderRequirement[] };
const examples = [
  { icon: "☀", title: "Daily WhatsApp greeting", prompt: "Every day at 8 AM, send the message Good morning to my WhatsApp number." , tag: "Scheduled" },
  { icon: "▤", title: "Capture new leads", prompt: "When someone submits my website form, add them to Google Sheets, send a WhatsApp welcome message and notify my sales team.", tag: "Lead management" },
  { icon: "✉", title: "Daily support digest", prompt: "Every weekday at 9 AM, collect new support tickets, classify them with AI and email me a priority summary.", tag: "AI workflow" },
  { icon: "⌘", title: "GitHub pull request assistant", prompt: "When a GitHub pull request is opened, run checks, summarize the changes with AI and notify our Slack channel.", tag: "Developer tools" },
  { icon: "◎", title: "Complete website health audit", prompt: "Test my website completely. Ask me for the URL if it is missing, inspect functionality, errors, loading speed, mobile layout and security indicators, then generate a detailed PDF report.", tag: "Website testing" }
];
const initialTime = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
function normalizeVoiceTranscript(value: string): string {
  const words = value.trim().split(/\s+/).filter(Boolean);
  const keyOf = (word: string) => word.toLocaleLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
  const keys = words.map(keyOf);
  if (words.length > 1 && keys[0] && keys.every(key => key === keys[0])) return words[0];
  const output: string[] = [];
  let previousKey = "";
  let runLength = 0;
  for (const word of words) {
    const key = keyOf(word);
    if (key && key === previousKey) {
      runLength += 1;
      if (runLength >= 3) {
        if (runLength === 3) output.pop();
        continue;
      }
    } else {
      previousKey = key;
      runLength = 1;
    }
    output.push(word);
  }
  return output.join(" ");
}

function extractEmailDraft(nodes: WorkflowNodeConfig[]): PlanResult["emailDraft"] {
  const send = nodes.find((node) => String(node.data?.category || (node as WorkflowNodeConfig & { type?: string }).type || "").toLowerCase() === "integration" && node.data?.config?.action === "gmail.send");
  if (!send) return undefined;
  const payload = send.data?.config?.payload || {};
  const trigger = nodes.find((node) => String(node.data?.category || (node as WorkflowNodeConfig & { type?: string }).type || "").toLowerCase() === "trigger" && node.data?.config?.trigger === "schedule");
  const cfg = trigger?.data?.config || {};
  const timezone = String(cfg.timezone || "Asia/Kolkata");
  const cron = String(cfg.cron || "").trim().split(/\s+/);
  let time = "09:00";
  if (cfg.run_at) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(cfg.run_at)).map(p => [p.type,p.value]));
    time = String(parts.hour || "09").padStart(2,"0") + ":" + String(parts.minute || "00").padStart(2,"0");
  } else if (cron.length === 5) {
    time = String(cron[1]).padStart(2,"0") + ":" + String(cron[0]).padStart(2,"0");
  }
  const schedule = !trigger ? "now" : cfg.once === true ? "once" : cron[4] === "1-5" ? "weekdays" : cron[2] !== "*" ? "monthly" : cron[4] !== "*" ? "weekly" : "daily";
  const date = cfg.run_at ? new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(cfg.run_at)) : new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const documentNodes = nodes.filter((node) => String(node.data?.category || (node as WorkflowNodeConfig & { type?: string }).type || "").toLowerCase() === "document"); const attachments = documentNodes.map((node) => { const config = node.data?.config || {}; const format = String(config.format || "pdf").toLowerCase(); const baseName = String(config.fileName || config.title || "AUTONOMIQ report"); return { fileName: baseName.toLowerCase().endsWith("."+format) ? baseName : baseName+"."+format, mimeType: format === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : "application/pdf" }; });
  const rawBody = String(payload.body || "");
  const hasWorkflowOutputTemplate = /\{\{\s*[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_.-]+)?\s*\}\}/.test(rawBody);
  const body = hasWorkflowOutputTemplate
    ? "AUTONOMIQ will insert the result from the preceding workflow step here after it completes. The email will be checked before sending."
    : rawBody;
  return { to: String(payload.to || ""), subject: String(payload.subject || "Message from AUTONOMIQ"), body, schedule, date, time, timezone, attachments };
}


function extractPlanIntegrations(nodes: WorkflowNodeConfig[]): NonNullable<PlanResult["integrations"]> {
  const labels: Record<string, string> = {
    "gmail.send": "Gmail", "gmail.search": "Gmail", "gmail.get": "Gmail", "gmail.reply": "Gmail", "gmail.digest": "Gmail",
    "sheets.append": "Google Sheets", "chat.postMessage": "Slack", "issues.create": "GitHub", "mail.send": "Microsoft Outlook", "whatsapp.send": "WhatsApp"
  };
  const found = new Map<string, NonNullable<PlanResult["integrations"]>[number]>();
  for (const node of nodes) {
    if (String(node.data?.category || (node as WorkflowNodeConfig & { type?: string }).type || "").toLowerCase() !== "integration") continue;
    const cfg = node.data?.config || {};
    const action = String(cfg.action || "");
    const id = String((cfg as Record<string, unknown>).integrationId || "");
    const name = labels[action] || action.split(".")[0] || "App integration";
    const key = id || name;
    if (!found.has(key)) found.set(key, { name, reason: "Required by this workflow", connected: Boolean(id) });
  }
  return [...found.values()];
}

function emailDraftForMessage(messages: Message[], message: Message): PlanResult["emailDraft"] {
  if (message.role !== "assistant" || !message.jobId) return undefined;
  const requiresIntegrationPermission = (message.requirements || []).some(item => item.type === "integration_permission");
  if (requiresIntegrationPermission) return undefined;
  if ((message.requirements || []).some(item => item.type === "integration_permission")) return undefined;
  if (message.plan?.emailDraft) {
    const priorText = messages.slice(0, Math.max(messages.findIndex(item => item.id === message.id), 0)).filter(item => item.role === "user").map(item => item.text).join("\\n");
    const scheduledIntent = /\\b(schedule|scheduled|every day|daily|weekdays|weekly|monthly|tomorrow|tonight|at \\d|\\d{1,2}:\\d{2}|\\d{1,2}\\s?(?:am|pm))\\b/i.test(priorText);
    return { ...message.plan.emailDraft, schedule: message.plan.emailDraft.schedule || (scheduledIntent ? "once" : "now") };
  }
  // A mail composer is shown only when the backend returns an actual structured
  // email draft or explicit email fields. Never infer mail from generic text.
  const structuredEmailRequirement = (message.requirements || []).some(item =>
    (/^(to|recipient|recipient_email|email|subject|body|message)$/i.test(String(item.field || "").trim())
      || (item.type === "integration_input" && item.action === "gmail.send" && (item.missing || []).some(key => ["to","subject","body"].includes(String(key).toLowerCase()))))
    && /email|gmail|mail/i.test([item.integration,item.provider,item.action,item.type,item.message,item.reason].filter(Boolean).join(" "))
  );
  return structuredEmailRequirement
    ? { to: "", subject: "Message from AUTONOMIQ", body: "", schedule: "now", date: "", time: "", timezone: "Asia/Kolkata" }
    : undefined;
}

type DynamicClarificationField = { key: string; label: string; type: "text" | "email" | "tel" | "textarea" | "url" | "number" | "date" | "time"; placeholder: string; required: boolean; };
type DynamicClarificationForm = { fields: DynamicClarificationField[]; scheduled: boolean; channel: string };
function dynamicClarificationForMessage(messages: Message[], message: Message): DynamicClarificationForm | undefined {
  if (message.role !== "assistant" || !message.jobId || emailDraftForMessage(messages, message)) return undefined;
  const index = messages.findIndex(item => item.id === message.id);
  const prior = messages.slice(0, Math.max(index, 0)).filter(item => item.role === "user").map(item => item.text).join("\n");
  const reqs = message.requirements || [];
  if (reqs.some(item => item.type === "integration_permission")) return { fields: [], scheduled: false, channel: "Gmail permission" };
  const requirementText = reqs.map(item => [item.message, item.reason, item.field, item.action].filter(Boolean).join(" ")).join("\n");
  const context = (prior + "\n" + message.text + "\n" + requirementText).toLowerCase();
  const channel = /whatsapp/.test(context) ? "WhatsApp" : /\b(?:sms|text message|text me)\b/.test(context) ? "SMS" : /\bslack\b/.test(context) ? "Slack" : /\btelegram\b/.test(context) ? "Telegram" : /\b(?:github|pull request|issue)\b/.test(context) ? "GitHub" : /\b(?:email|gmail)\b/.test(context) ? "Email" : "Automation";
  const scheduled = ["WhatsApp","SMS","Telegram","Slack","Email"].includes(channel) || /\b(schedule|scheduled|at \d|every day|daily|weekdays|weekly|monthly|tomorrow|tonight|\d{1,2}:\d{2}|\d{1,2}\s?(?:am|pm))\b/i.test(context) || /date|time|timezone|recurrence|schedule/.test(requirementText.toLowerCase());
  const missing = (pattern: RegExp) => pattern.test((requirementText + "\n" + message.text).toLowerCase()) || reqs.some(item => pattern.test(String(item.field || "").toLowerCase()) || (item.missing || []).some(value => pattern.test(String(value).toLowerCase())));
  const fields: DynamicClarificationField[] = [];
  const add = (key: string, label: string, type: DynamicClarificationField["type"], placeholder: string, pattern: RegExp) => {
    if (missing(pattern) && !fields.some(field => field.key === key)) fields.push({ key, label, type, placeholder, required: true });
  };
  const phoneChannel = ["WhatsApp","SMS","Telegram"].includes(channel);
  const communicationChannel = ["WhatsApp","SMS","Telegram","Slack","Email"].includes(channel);
  for (const item of reqs) {
    const rawKey = String(item.field || "").trim().toLowerCase().replace(/[^a-z0-9_]/g, "_");
    if (!rawKey) continue;
    if (scheduled && ["schedule","date","time","timezone","recurrence","scheduled_date","scheduled_time"].includes(rawKey)) continue;
    let key = rawKey;
    if (phoneChannel && ["to","recipient","phone","phone_number","mobile","recipient_phone"].includes(rawKey)) key = "recipient_phone";
    if (channel === "Email" && ["to","recipient","email","recipient_email"].includes(rawKey)) key = "recipient_email";
    if (communicationChannel && ["body","text","message","content"].includes(rawKey)) key = "message";
    if (channel === "Slack" && ["to","recipient","channel_id"].includes(rawKey)) key = "channel";
    if (channel === "GitHub" && ["repo","repository_name"].includes(rawKey)) key = "repository";
    const rawType = String(item.fieldType || item.type || "").toLowerCase();
    const type: DynamicClarificationField["type"] = key === "recipient_phone" ? "tel" : key === "recipient_email" ? "email" : key === "message" || key === "body" ? "textarea" : /date/.test(rawType) ? "date" : /time/.test(rawType) ? "time" : /email/.test(rawType) ? "email" : /phone|tel/.test(rawType) ? "tel" : /long|textarea/.test(rawType) ? "textarea" : /url|link/.test(rawType) ? "url" : /number|integer/.test(rawType) ? "number" : "text";
    const label = key === "recipient_phone" ? "Recipient phone number" : key === "recipient_email" ? "Recipient email address" : key === "message" ? (channel === "Email" ? "Email message" : "Message") : item.label || key.replace(/_/g, " ").replace(/\b\w/g, value => value.toUpperCase());
    const placeholder = key === "recipient_phone" ? "+91 98765 43210" : key === "recipient_email" ? "name@example.com" : key === "message" ? "Write the message to send…" : item.placeholder || label;
    if (!fields.some(field => field.key === key)) fields.push({ key, label, type, placeholder, required: item.required !== false });
  }
  if (phoneChannel) {
    add("recipient_phone", "Recipient phone number", "tel", "+91 98765 43210", /phone|mobile|number|recipient|\bto\b/);
    add("message", "Message", "textarea", "Write the message to send…", /message|body|text|content/);
  } else if (channel === "Slack") {
    add("channel", "Slack channel or recipient", "text", "#general or a member", /channel|recipient|user|\bto\b/);
    add("message", "Message", "textarea", "Write the Slack message…", /message|body|text|content/);
  } else if (channel === "GitHub") {
    add("repository", "GitHub repository", "text", "owner/repository", /repository|repo/);
    add("title", "Title", "text", "Issue or pull request title", /title/);
    add("body", "Description", "textarea", "Add details…", /body|description|comment/);
  } else if (channel === "Email") {
    add("recipient_email", "Recipient email address", "email", "name@example.com", /email|recipient|\bto\b/);
    add("subject", "Subject", "text", "Write an email subject…", /subject/);
    add("message", "Email message", "textarea", "Write the email message…", /message|body|content|text/);
  } else {
    add("recipient_email", "Recipient email address", "email", "name@example.com", /email|recipient/);
    add("recipient_phone", "Recipient phone number", "tel", "+91 98765 43210", /phone|mobile|number/);
    add("message", "Message or content", "textarea", "Enter the content to send…", /message|body|content|text/);
    add("url", "Website or resource URL", "url", "https://example.com", /url|website|link/);
  }
  if (fields.length === 0) {
    const first = reqs.find(item => item.message || item.reason);
    fields.push({ key: "details", label: first?.label || "Required details", type: "textarea", placeholder: first?.message || first?.reason || "Enter the missing details…", required: true });
  }
  return { fields, scheduled, channel };
}

export default function AIBuilderPage() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PlanResult | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [model, setModel] = useState("auto");
  const [phase, setPhase] = useState("Understanding your request");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  useEffect(() => { if (typeof window !== "undefined" && window.matchMedia("(max-width: 820px)").matches) setSidebarOpen(false); }, []);
  const [showExamples, setShowExamples] = useState(true);
  const [historySearch, setHistorySearch] = useState("");
  const [activeTab, setActiveTab] = useState<"workflow" | "activity">("workflow");
  const [copied, setCopied] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [accountLabel, setAccountLabel] = useState("Workspace member");
  const [accepting, setAccepting] = useState(false);
  const [clarificationAnswers, setClarificationAnswers] = useState<Record<string,string>>({});
  const [dynamicClarificationAnswers, setDynamicClarificationAnswers] = useState<Record<string,Record<string,string>>>({});
  const [emailSchedules, setEmailSchedules] = useState<Record<string,string>>({});
  const [emailTimes, setEmailTimes] = useState<Record<string,string>>({});
  const [emailDates, setEmailDates] = useState<Record<string,string>>({});
  const [emailTimezones, setEmailTimezones] = useState<Record<string,string>>({});
  const [emailRecipients, setEmailRecipients] = useState<Record<string,string>>({});
  const [emailSubjects, setEmailSubjects] = useState<Record<string,string>>({});
  const [resumingJobId, setResumingJobId] = useState<string|null>(null);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [artifactBusy, setArtifactBusy] = useState(false);
  const threadRef = useRef<HTMLDivElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const voiceMonitorRef = useRef<number | null>(null);
  const voiceAudioContextRef = useRef<AudioContext | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const submitLockRef = useRef(false);
  const scrollToLatest = (behavior: ScrollBehavior = "smooth") => {
    const thread = threadRef.current;
    if (thread && shouldAutoScrollRef.current) thread.scrollTo({ top: thread.scrollHeight, behavior });
  };
  useEffect(() => { scrollToLatest("auto"); }, [messages, busy, phase]);
  useEffect(() => { if (window.matchMedia("(max-width: 560px)").matches) setSidebarOpen(false); }, []);
  useEffect(() => () => {
    try { mediaRecorderRef.current?.stop(); } catch { /* recorder may already be stopped */ }
    if (voiceMonitorRef.current !== null) window.clearInterval(voiceMonitorRef.current);
    voiceMonitorRef.current = null;
    const context = voiceAudioContextRef.current;
    voiceAudioContextRef.current = null;
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
  }, []);
  async function toggleVoiceInput() {
    if (transcribing) return;
    if (listening) {
      try { mediaRecorderRef.current?.stop(); } catch { setSpeechError("The recording could not be stopped. Please retry."); }
      return;
    }
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setSpeechError("Voice recording needs a secure HTTPS page and a browser with microphone recording support. Open AUTONOMIQ in the latest Chrome, Edge or Safari.");
      return;
    }
    setSpeechError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      const mimeType = mimeCandidates.find(type => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      audioChunksRef.current = [];
      mediaStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data?.size) audioChunksRef.current.push(event.data); };
      recorder.onerror = () => {
        setSpeechError("Audio recording failed. Check microphone permissions and try again.");
        setListening(false);
        if (voiceMonitorRef.current !== null) window.clearInterval(voiceMonitorRef.current);
        voiceMonitorRef.current = null;
        const context = voiceAudioContextRef.current;
        voiceAudioContextRef.current = null;
        if (context && context.state !== "closed") void context.close().catch(() => undefined);
        stream.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
      };
      recorder.onstop = async () => {
        setListening(false);
        if (voiceMonitorRef.current !== null) window.clearInterval(voiceMonitorRef.current);
        voiceMonitorRef.current = null;
        const context = voiceAudioContextRef.current;
        voiceAudioContextRef.current = null;
        if (context && context.state !== "closed") void context.close().catch(() => undefined);
        stream.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
        mediaRecorderRef.current = null;
        const actualType = recorder.mimeType || audioChunksRef.current[0]?.type || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type: actualType });
        audioChunksRef.current = [];
        if (blob.size < 256) { setSpeechError("No speech recording was captured. Tap the microphone and speak, then tap again to finish."); return; }
        if (blob.size > 25 * 1024 * 1024) { setSpeechError("This recording is too large. Please record a shorter request."); return; }
        const extension = actualType.includes("mp4") ? "mp4" : actualType.includes("ogg") ? "ogg" : actualType.includes("wav") ? "wav" : actualType.includes("mpeg") ? "mp3" : "webm";
        const form = new FormData();
        form.append("file", new File([blob], "autonomiq-voice." + extension, { type: actualType }));
        setTranscribing(true);
        setSpeechError(null);
        try {
          const supabase = createClient();
          const { data: sessionResult, error: sessionError } = await supabase.auth.getSession();
          if (sessionError) throw new Error("Could not verify your sign-in session. Sign in again and retry voice input.");
          const accessToken = sessionResult.session?.access_token;
          if (!accessToken) throw new Error("Your session is missing or expired. Sign in again, then retry voice input.");
          const { data, error } = await supabase.functions.invoke("voice-transcription", {
            body: form,
            headers: { Authorization: `Bearer ${accessToken}` },
          });
          if (error) throw new Error(error.message || "Voice transcription service is unavailable.");
          if (!data?.ok || typeof data.text !== "string" || !data.text.trim()) throw new Error(data?.error || "No speech was recognised. Please try again.");
          const transcript = normalizeVoiceTranscript(data.text);
          if (!transcript) throw new Error("No clear speech was recognised. Please record again.");
          setPrompt(current => [current.trimEnd(), transcript].filter(Boolean).join(current.trim() ? " " : ""));
        } catch (error) {
          setSpeechError(error instanceof Error ? error.message : "Could not transcribe the recording. Please retry.");
        } finally {
          setTranscribing(false);
        }
      };
      recorder.start(250);
      // Reflect the active recording immediately; AudioContext.resume() may be asynchronous.
      setListening(true);
      // Automatically stop after speech pauses, so users do not have to tap twice.
      // Manual stop remains available if the browser does not expose AudioContext.
      if (typeof window.AudioContext !== "undefined") {
        try {
          const context = new AudioContext();
          await context.resume();
          const analyser = context.createAnalyser();
          analyser.fftSize = 512;
          context.createMediaStreamSource(stream).connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);
          const startedAt = Date.now();
          let detectedSpeech = false;
          let lastSpeechAt = 0;
          voiceAudioContextRef.current = context;
          voiceMonitorRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(samples);
            let energy = 0;
            for (const sample of samples) {
              const normalized = (sample - 128) / 128;
              energy += normalized * normalized;
            }
            const rms = Math.sqrt(energy / samples.length);
            const now = Date.now();
            if (rms > 0.014) {
              detectedSpeech = true;
              lastSpeechAt = now;
            }
            if ((detectedSpeech && now - lastSpeechAt > 1100) || now - startedAt > 60000) {
              if (recorder.state === "recording") recorder.stop();
            }
          }, 200);
        } catch {
          // The user can still tap the microphone again to stop recording manually.
        }
      }
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      setListening(false);
      const name = error instanceof Error ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") setSpeechError("Microphone access is blocked. In Chrome, click the site controls icon left of the address bar → Site settings → Microphone → Allow, then reload AUTONOMIQ. Also check Windows Settings → Privacy & security → Microphone and allow desktop apps.");
      else if (name === "NotFoundError" || name === "DevicesNotFoundError") setSpeechError("No microphone was found on this device.");
      else if (name === "NotReadableError" || name === "TrackStartError") setSpeechError("The microphone is busy in another app. Close other recording apps and retry.");
      else setSpeechError("The microphone could not start. Check browser permissions and try again.");
    }
  }
  async function exportArtifact(format: "pdf" | "docx") {
    const content = latestPlan ? [latestPlan.title || "AUTONOMIQ report", latestPlan.summary || "", ...(latestPlan.steps || []).map((step, i) => `${i + 1}. ${step.title || "Step"}\n${step.description || ""}`)].filter(Boolean).join("\n\n") : messages.map(message => `${message.role.toUpperCase()}: ${message.text}`).join("\n\n");
    if (!content.trim()) { setSpeechError("Create a summary or report before exporting."); return; }
    setArtifactBusy(true); setSpeechError(null);
    try {
      const response = await fetch("/api/ai/artifacts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ format, title: latestPlan?.title || "AUTONOMIQ report", content }) });
      if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || "Document generation is unavailable."); }
      const blob = await response.blob(), url = URL.createObjectURL(blob);
      const anchor = document.createElement("a"); anchor.href = url; anchor.download = `autonomiq-report.${format}`; anchor.click(); URL.revokeObjectURL(url);
    } catch (error) { setSpeechError(error instanceof Error ? error.message : "Could not generate document."); }
    finally { setArtifactBusy(false); }
  }
  useEffect(() => { let active = true; fetch("/api/ai/conversations", { cache: "no-store" }).then(r => r.ok ? r.json() : Promise.reject()).then(d => { if (active) setConversations(Array.isArray(d.conversations) ? d.conversations : []); }).catch(() => {}).finally(() => { if (active) setHistoryLoading(false); }); return () => { active = false; }; }, []);
  useEffect(() => { let active = true; createClient().auth.getUser().then(({data}) => { if(active && data.user) setAccountLabel(data.user.email || data.user.user_metadata?.full_name || "Workspace member"); }).catch(() => {}); return () => { active = false; }; }, []);

  const phases = useMemo(() => [
    "Understanding your request", "Planning the workflow", "Checking available connections",
    "Preparing workflow structure", "Validating the plan"
  ], []);

  async function signOut() {
    try {
      const { error } = await createClient().auth.signOut();
      if (error) throw error;
      router.replace("/login");
      router.refresh();
    } catch (error) {
      setMessages(old => [...old, { id: Date.now(), role: "assistant", text: error instanceof Error ? error.message : "Unable to sign out. Please retry.", time: initialTime(), error: true }]);
    }
  }

  async function openConversation(id: string) {
    if (busy) return;
    try {
      const response = await fetch("/api/ai/messages?conversationId=" + encodeURIComponent(id), { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load this conversation.");
      const restored: Message[] = (data.messages || []).map((item: StoredMessage) => ({ id: item.id, role: item.role, text: item.content?.text || "", time: new Date(item.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }), plan: item.content?.plan, jobId:item.content?.plan?.jobId, requirements:item.content?.plan?.status==="needs_input"?(item.content?.plan?.questions||[]).map((message:string)=>({message})):undefined }));
      setConversationId(id); setMessages(restored); setResult([...restored].reverse().find(m => m.plan)?.plan || null); setShowExamples(false); setActiveTab("workflow");
    } catch (error) { setMessages(old => [...old, { id: Date.now(), role: "assistant", text: error instanceof Error ? error.message : "Could not load conversation.", time: initialTime(), error: true }]); }
  }
  async function ensureConversation(firstText: string) {
    if (conversationId) return conversationId;
    const response = await fetch("/api/ai/conversations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: firstText.slice(0, 72) }) });
    const data = await response.json();
    if (!response.ok || !data.conversation?.id) throw new Error(data.error || "Could not create a saved conversation.");
    setConversationId(data.conversation.id); setConversations(old => [data.conversation, ...old]); return data.conversation.id as string;
  }
  async function saveMessage(id: string, role: "user" | "assistant", text: string, plan?: PlanResult) {
    const response = await fetch("/api/ai/messages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: id, role, text, plan }) });
    if (!response.ok) { const data = await response.json().catch(() => ({})); throw new Error(data.error || "Message could not be saved."); }
  }
  async function renameConversation(item: ChatConversation) {
    const title = window.prompt("Rename conversation", item.title);
    if (!title?.trim() || title.trim() === item.title) return;
    const response = await fetch("/api/ai/conversations", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id, title }) });
    const data = await response.json(); if (!response.ok) { window.alert(data.error || "Rename failed."); return; }
    setConversations(old => old.map(c => c.id === item.id ? { ...c, title: data.conversation.title } : c));
  }
  async function deleteConversation(item: ChatConversation) {
    if (!window.confirm("Delete \"" + item.title + "\" and its messages? This cannot be undone.")) return;
    const response = await fetch("/api/ai/conversations", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: item.id }) });
    const data = await response.json(); if (!response.ok) { window.alert(data.error || "Delete failed."); return; }
    setConversations(old => old.filter(c => c.id !== item.id));
    if (conversationId === item.id) { setConversationId(null); setMessages([]); setResult(null); setShowExamples(true); }
  }
  function newChat() {
    if (busy) return;
    setConversationId(null); setMessages([]); setResult(null); setPrompt(""); setShowExamples(true); setActiveTab("workflow");
  }
  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const text = prompt.trim();
    if (!text || busy || submitLockRef.current) return;
    const websiteAuditIntent = /\b(?:test|audit|check|scan|inspect)\b[\s\S]{0,80}\b(?:website|web site|site|web app|web application)\b/i.test(text) || /\b(?:website|web site|site|web app|web application)\b[\s\S]{0,80}\b(?:test|audit|check|scan|inspect)\b/i.test(text);
    if (websiteAuditIntent) { setPrompt(""); router.push("/website-audits?prompt=" + encodeURIComponent(text)); return; }
    submitLockRef.current = true;
    setMessages(old => [...old, { id: Date.now(), role: "user", text, time: initialTime() }]);
    setPrompt(""); setBusy(true); setResult(null); setShowExamples(false);
    setPhase("Queueing your automation request");
    let activeConversationId: string | null = conversationId;
    try {
      const savedConversationId = await ensureConversation(text);
      activeConversationId = savedConversationId;
      await saveMessage(savedConversationId, "user", text);
      const response = await fetch("/api/ai/plan", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: text, conversationId: savedConversationId, model, mode: "workflow_plan", responseFormat: "workflow_spec" })
      }).catch(() => null);
      if (!response) throw new Error("The AI Builder connection was interrupted while queueing your request. Your chat is preserved; retry when the connection is stable.");
      const queued = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(queued.error?.message || "Could not process your request.");
      if (queued.type === "assistant_answer") {
        const answer = String(queued.text || "").trim();
        if (!answer) throw new Error("The assistant returned an empty answer. Please retry.");
        setMessages(old => [...old, { id: Date.now() + 1, role: "assistant", text: answer, time: initialTime() }]);
        await saveMessage(savedConversationId, "assistant", answer);
        return;
      }
      if (!queued.jobId) throw new Error(queued.error?.message || "Could not queue your automation request.");
      setPhase("AI agent is building your workflow");
      let completed = false;
      for (let attempt = 0; attempt < 120; attempt++) {

        const statusResponse = await fetch(`/api/ai/jobs?jobId=${encodeURIComponent(queued.jobId)}`, { cache: "no-store" }).catch(() => null);
        if (!statusResponse) { if (attempt < 119) continue; throw new Error("The AI Builder job is still saved, but its status service could not be reached. Reopen this chat to check progress."); }
        const statusData = await statusResponse.json().catch(() => ({}));
        if (!statusResponse.ok) throw new Error(statusData.error?.message || "Could not retrieve AI Builder progress.");
        const job = statusData.job;
        if (job.status === "succeeded") {
          if (job.result?.type === "assistant_answer") {
            const answer = String(job.result.text || "").trim();
            if (!answer) throw new Error("The assistant completed without a usable answer. Please retry.");
            setMessages(old => [...old, { id: Date.now() + 1, role: "assistant", text: answer, time: initialTime() }]);
            await saveMessage(savedConversationId, "assistant", answer);
            completed = true; break;
          }
          const draft = job.result?.draft;
          const graph = draft?.proposed_definition || {};
          const nodes = Array.isArray(graph.nodes) ? graph.nodes : [];
          const steps = nodes.map((node: WorkflowNodePreview, index: number) => ({
            id: String(node.id ?? index),
            title: String(node.data?.title ?? node.type ?? `Step ${index + 1}`),
            description: String(node.data?.subtitle ?? node.data?.category ?? "Workflow action"),
            kind: String(node.data?.category ?? node.type ?? "action")
          }));
          const emailDraft = extractEmailDraft(nodes) || job.result?.emailDraft;
          const plan: PlanResult = {
            title: draft?.name || "AI generated workflow",
            summary: "I built and validated your workflow. Review the generated steps and required connections before activation.",
            steps, workflow: { nodes, edges: Array.isArray(graph.edges) ? graph.edges : [] }, integrations: extractPlanIntegrations(nodes), emailDraft,
            draftId: draft?.id, planId: job.result?.planId, status: "draft"
          };
          setResult(plan);
          setMessages(old => [...old, { id: Date.now() + 1, role: "assistant", text: plan.summary || "Workflow generated.", time: initialTime(), plan }]);
          await saveMessage(savedConversationId, "assistant", plan.summary || "Workflow generated.", plan);
          completed = true; break;
        }
        if (job.status === "needs_input") {
          const requirements = Array.isArray(job.requirements) ? job.requirements : [];
          const message = requirements.map((item: BuilderRequirement) => item.message || item.reason || item.provider || "Additional setup required").join("\n");
          const reply = message || "I need one more detail before I can continue.";
          const pendingEmailDraft = job.result?.emailDraft;
          const pendingPlan: PlanResult | undefined = pendingEmailDraft ? { title: "Email draft", emailDraft: pendingEmailDraft, planId: job.result?.planId, status: "needs_input", jobId: queued.jobId } : undefined;
          setMessages(old => [...old, { id: Date.now() + 1, role: "assistant", text: reply, time: initialTime(), error: false, jobId: queued.jobId, requirements, plan: pendingPlan }]);
          await saveMessage(savedConversationId, "assistant", reply, pendingPlan || { title:"Additional information required", summary:reply, questions:requirements.map((item: BuilderRequirement)=>item.message||item.reason||"Additional information required"), status:"needs_input", jobId:queued.jobId });
          completed = true; break;
        }
        if (job.status === "failed" || job.status === "cancelled") {
          const detail = job.error;
          throw new Error(detail?.message || "AI workflow generation failed.");
        }
        setPhase(job.stage?.replaceAll("_", " ") || "Building workflow");
        await new Promise(resolve => window.setTimeout(resolve, 500));
      }
      if (!completed) throw new Error("Your workflow is still processing. Check the job again shortly; it remains saved in the background.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unable to reach the AI Builder.";
      setMessages(old => [...old, { id: Date.now() + 1, role: "assistant", text: message, time: initialTime(), error: true }]);
      if (activeConversationId) await saveMessage(activeConversationId, "assistant", message).catch(() => {});
    } finally {
      submitLockRef.current = false;
      setBusy(false);
    }
  }
  function onComposerKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); }
  }
  async function copyPrompt(value: string) {
    try { await navigator.clipboard.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1400); } catch { setCopied(false); }
  }
  async function acceptDraft(activate = false, sendNow = false, targetPlan?: PlanResult) {
    const plan = targetPlan || latestPlan;
    if (!plan) return;
    const draftId = plan.draftId;
    if (!draftId || accepting || (activate ? plan.activated : plan.accepted)) return;
    setAccepting(true);
    try {
      const response = await fetch("/api/ai/accept", { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({draftId,planId:plan?.planId,name:plan?.title,activate}) }).catch(() => null);
      if (!response) throw new Error("The workflow service could not be reached. Your generated draft is still saved; check Workflows before retrying.");
      const data = await response.json().catch(()=>({}));
      if (!response.ok) throw new Error(typeof data.error === "string" ? data.error : data.error?.message || "Could not save this workflow.");
      const workflowId = data.workflow?.id || data.workflowId || plan.workflowId;
      let runId: string | undefined, runStatus = "queued", runError = "";
      if (sendNow) {
        if (!workflowId) throw new Error("Workflow was approved but no workflow ID was returned.");
        const runResponse = await fetch("/api/runs",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({workflowId,input:{},triggerType:"manual"})}).catch(() => null);
        if (!runResponse) throw new Error("The workflow was approved, but the execution queue could not be reached. Check Activity before retrying to avoid duplicate sends.");
        const runData = await runResponse.json().catch(()=>({}));
        if (!runResponse.ok) throw new Error(runData.error?.message || runData.error || "Email workflow could not be queued.");
        runId = String(runData.run?.id || runData.runId || "");
        runStatus = String(runData.run?.status || "queued");
        if (runId && !["succeeded","failed"].includes(runStatus)) {
          for (let attempt=0; attempt<25; attempt++) {
            await new Promise(resolve=>window.setTimeout(resolve,1000));
            const statusResponse = await fetch("/api/runs",{cache:"no-store"}).catch(() => null);
            if (!statusResponse) continue;
            const statusData = await statusResponse.json().catch(()=>({}));
            const runs = Array.isArray(statusData.runs) ? statusData.runs as { id?: string; status?: string; error?: { message?: string } | string }[] : [];
            const current = runs.find(item=>String(item.id)===runId);
            if (current) { runStatus=String(current.status || runStatus); runError=typeof current.error==="string"?current.error:current.error?.message||""; }
            if (["succeeded","failed"].includes(runStatus)) break;
          }
        }
      }
      const next = {...plan,accepted:true,activated:activate || plan.activated,workflowId,runId};
      if (result?.draftId === draftId) setResult(next);
      setMessages(old => old.map(m => m.plan?.draftId === draftId ? {...m,plan:next} : m));
      if (sendNow) setMessages(old => [...old,{id:Date.now()+1,role:"assistant",text:runStatus==="succeeded"?"Gmail accepted the email send request. The workflow completed successfully.":runStatus==="failed"?"The email workflow failed before Gmail confirmed the send. "+runError:"Email workflow approved and queued. Check Activity for the final execution result; this is not yet a delivery confirmation.",time:initialTime(),error:runStatus==="failed"}]);
      else if (activate) setMessages(old => [...old,{id:Date.now()+1,role:"assistant",text:plan.emailDraft?"Email schedule approved and activated. AUTONOMIQ will run it at the selected time.":"Workflow published and its configured triggers are active.",time:initialTime()}]);
    } catch (error) {
      setMessages(old => [...old,{id:Date.now(),role:"assistant",text:error instanceof Error?error.message:"Could not save workflow.",time:initialTime(),error:true}]);
    } finally { setAccepting(false); }
  }
  async function resumeClarification(parentJobId:string) {
    const message=messages.find(m=>m.jobId===parentJobId);
    const requiresIntegrationPermission=Boolean(message?.requirements?.some(item=>item.type==="integration_permission"));
    const pendingEmailDraft=message ? emailDraftForMessage(messages,message) : undefined;
    const rawAnswer=(clarificationAnswers[parentJobId]||pendingEmailDraft?.body||"").trim();
    if(resumingJobId)return;
    const schedule=emailSchedules[parentJobId]||pendingEmailDraft?.schedule||"once";
    const recipient=(emailRecipients[parentJobId]||pendingEmailDraft?.to||"").trim();
    const subject=(emailSubjects[parentJobId]||pendingEmailDraft?.subject||"Message from AUTONOMIQ").trim();
    const selectedDate=emailDates[parentJobId]||pendingEmailDraft?.date||"";
    const selectedTime=emailTimes[parentJobId]||pendingEmailDraft?.time||"";
    const timezone=emailTimezones[parentJobId]||pendingEmailDraft?.timezone||"Asia/Kolkata";
    const parentMessage=message || messages.find(item=>item.jobId===parentJobId);
    const dynamicForm=parentMessage ? dynamicClarificationForMessage(messages,parentMessage) : undefined;
    const dynamicValues=dynamicClarificationAnswers[parentJobId]||{};
    if(requiresIntegrationPermission){
      // Reconnect the provider in Integrations, then resume without entering credentials.
    }else if(pendingEmailDraft){
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)||!rawAnswer||(schedule!=="now"&&!selectedTime)||(schedule==="once"&&!selectedDate))return;
    }else if(dynamicForm){
      if(dynamicForm.fields.some(field=>field.required&&!String(dynamicValues[field.key]||"").trim()))return;
      if(dynamicForm.scheduled&&schedule!=="now"&&(!selectedTime||(schedule==="once"&&!selectedDate)))return;
    }else if(!rawAnswer)return;
    const dynamicAnswer=dynamicForm ? dynamicForm.fields.map(field=>field.label+": "+String(dynamicValues[field.key]||"").trim()).join("\n") : "";
    const answer=requiresIntegrationPermission ? "I reconnected Google and granted Gmail read access. Continue the original workflow." : pendingEmailDraft
      ? "To: "+recipient+"\nSubject: "+subject+"\nMessage: "+rawAnswer+"\nSchedule: "+schedule+(schedule!=="now" ? "\nDate: "+selectedDate+"\nTime: "+selectedTime+"\nTimezone: "+timezone : "")
      : dynamicForm
        ? dynamicAnswer+(dynamicForm.scheduled ? "\nSchedule: "+schedule+(schedule!=="now" ? "\nDate: "+selectedDate+"\nTime: "+selectedTime+"\nTimezone: "+timezone : "") : "")
        : rawAnswer;
    const activeConversationId=conversationId;
    if(!activeConversationId){setMessages(old=>[...old,{id:Date.now(),role:"assistant",text:"Open the original conversation before resuming this request.",time:initialTime(),error:true}]);return;}
    setResumingJobId(parentJobId);setBusy(true);setPhase("Resuming your workflow request");
    try{
      const response=await fetch("/api/ai/resume",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({jobId:parentJobId,answer})}).catch(()=>null);
      if(!response)throw new Error("The AI Builder connection was interrupted. Your original request remains saved; retry resuming when the connection is stable.");
      const queued=await response.json().catch(()=>({}));
      if(!response.ok||!queued.jobId)throw new Error(queued.error?.message||"Could not resume this request.");
      const userConfirmation=requiresIntegrationPermission?"Google reconnected with Gmail read access":pendingEmailDraft?"Email details completed for "+recipient+" · "+schedule+(schedule!=="now"?" at "+selectedTime:""):dynamicForm?dynamicAnswer+(dynamicForm.scheduled?" · "+(schedule==="now"?"send now":schedule+" at "+selectedTime):""):rawAnswer;
      await saveMessage(activeConversationId,"user",userConfirmation);
      setMessages(old=>[...old,{id:Date.now(),role:"user",text:userConfirmation,time:initialTime()}]);
      setClarificationAnswers(old=>({...old,[parentJobId]:""}));setDynamicClarificationAnswers(old=>({...old,[parentJobId]:{}}));
      let completed=false;
      for(let attempt=0;attempt<120;attempt++){
        await new Promise(resolve=>window.setTimeout(resolve,1000));
        const statusResponse=await fetch("/api/ai/jobs?jobId="+encodeURIComponent(queued.jobId),{cache:"no-store"}).catch(()=>null);
        if(!statusResponse){if(attempt<119)continue;throw new Error("The resumed AI Builder job is still saved, but progress could not be reached. Reopen this chat to check it.");}
        const statusData=await statusResponse.json().catch(()=>({}));
        if(!statusResponse.ok)throw new Error(statusData.error?.message||"Could not retrieve resumed job status.");
        const job=statusData.job;
        if(job.status==="succeeded"){
          const draft=job.result?.draft,graph=draft?.proposed_definition||{},nodes=Array.isArray(graph.nodes)?graph.nodes:[];
          const plan:PlanResult={title:draft?.name||"AI generated workflow",summary:"Your clarification was applied. The workflow is generated and validated; review it before publishing.",steps:nodes.map((node:WorkflowNodePreview,index:number)=>({id:String(node.id??index),title:String(node.data?.title??node.type??("Step "+(index+1))),description:String(node.data?.subtitle??node.data?.category??"Workflow action"),kind:String(node.data?.category??node.type??"action")})),workflow:{nodes,edges:Array.isArray(graph.edges)?graph.edges:[]},integrations:extractPlanIntegrations(nodes),emailDraft:extractEmailDraft(nodes)||job.result?.emailDraft,draftId:draft?.id,planId:job.result?.planId,status:"draft"};
          setResult(plan);setMessages(old=>[...old,{id:Date.now()+1,role:"assistant",text:plan.summary!,time:initialTime(),plan}]);await saveMessage(activeConversationId,"assistant",plan.summary!,plan);completed=true;break;
        }
        if(job.status==="needs_input"){
          const requirements=Array.isArray(job.requirements)?job.requirements:[],reply=requirements.map((item:BuilderRequirement)=>item.message||item.reason||"Additional information required").join("\n")||"More information is required.";
          const pendingEmailDraft=job.result?.emailDraft;
          const pendingPlan:PlanResult|undefined=pendingEmailDraft?{title:"Email draft",emailDraft:pendingEmailDraft,planId:job.result?.planId,status:"needs_input",jobId:queued.jobId}:undefined;
          setMessages(old=>[...old,{id:Date.now()+1,role:"assistant",text:reply,time:initialTime(),jobId:queued.jobId,requirements,plan:pendingPlan}]);await saveMessage(activeConversationId,"assistant",reply,pendingPlan||{title:"Additional information required",summary:reply,questions:requirements.map((x:BuilderRequirement)=>x.message||x.reason||""),status:"needs_input",jobId:queued.jobId});completed=true;break;
        }
        if(job.status==="failed"||job.status==="cancelled")throw new Error(job.error?.message||"Workflow generation failed.");
        setPhase(String(job.stage||"Building workflow").replaceAll("_"," "));
      }
      if(!completed)throw new Error("The resumed request is still processing. Its job remains saved and can be checked again.");
    }catch(error){const message=error instanceof Error?error.message:"Unable to resume workflow.";setMessages(old=>[...old,{id:Date.now()+1,role:"assistant",text:message,time:initialTime(),error:true}]);await saveMessage(activeConversationId,"assistant",message).catch(()=>{});}
    finally{setBusy(false);setResumingJobId(null);}
  }
  const latestPlan = result || [...messages].reverse().find(m => m.plan)?.plan || null;

  return (
    <main className={`builder-root ${theme === "light" ? "theme-light" : ""}`}>
      <style jsx global>{`
        .builder-root{--b-bg:#05060F;--b-side:#080A15;--b-panel:#0B0E1B;--b-panel2:#101426;--b-line:#202943;--b-text:#F4F6FF;--b-muted:#8993ad;--b-soft:#b7c0d8;--b-accent:#283BFF;--b-mint:#35FEE4;--b-lime:#C8FF00;min-height:100vh;height:100dvh;display:flex;overflow:hidden;background:radial-gradient(ellipse at 58% -25%,#283bff28,transparent 42%),radial-gradient(ellipse at 0% 100%,#35fee408,transparent 35%),var(--b-bg);color:var(--b-text);font-family:var(--font-sans,Arial),sans-serif}
        .builder-root *{box-sizing:border-box}.builder-root button,.builder-root textarea,.builder-root select{font:inherit}.builder-root button{cursor:pointer;color:inherit}
        .theme-light{--b-bg:#f4f6fc;--b-side:#fff;--b-panel:#fff;--b-panel2:#f6f7fc;--b-line:#e1e5f0;--b-text:#151a2d;--b-muted:#69738c;--b-soft:#48516a;--b-accent:#384bdf;--b-mint:#087f77;background:#f4f6fc}
        .builder-sidebar{width:252px;flex:0 0 252px;background:var(--b-side);border-right:1px solid var(--b-line);display:flex;flex-direction:column;padding:18px 13px 14px;transition:width .2s,flex-basis .2s;min-height:0}
        .builder-sidebar.closed{width:0;flex-basis:0;padding-left:0;padding-right:0;overflow:hidden;border:0}
        .builder-brand{display:flex;align-items:center;gap:10px;padding:3px 7px 22px}.builder-brand-mark{width:34px;height:34px;display:grid;place-items:center;border-radius:11px;background:linear-gradient(145deg,#283BFF,#35FEE4);color:#07101c;box-shadow:0 0 24px #283bff44}.builder-brand b{font-size:12px;letter-spacing:1.3px;display:block}.builder-brand small{display:block;color:var(--b-muted);font-size:8px;letter-spacing:2px;margin-top:3px}
        .builder-new{height:39px;border:1px solid #4351d9;background:linear-gradient(100deg,#283BFF,#3548FF);border-radius:9px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:11px;font-weight:700;box-shadow:0 8px 22px #283bff2b}
        .builder-search{height:35px;margin:13px 0 19px;display:flex;align-items:center;gap:8px;padding:0 10px;border:1px solid var(--b-line);border-radius:8px;background:var(--b-panel);color:var(--b-muted)}.builder-search input{min-width:0;width:100%;border:0;outline:0;background:transparent;color:var(--b-text);font-size:10px}
        .builder-section-label{font-size:9px;font-weight:700;letter-spacing:1.4px;color:var(--b-muted);padding:0 8px 9px}.builder-history{display:grid;gap:4px;overflow:auto}.builder-history-row{display:flex;align-items:center;border-radius:8px;min-width:0}.builder-history-row.active,.builder-history-row:hover{background:var(--b-panel2)}.builder-history-row .builder-history-item{flex:1;min-width:0}.builder-history-action{width:25px;height:27px;flex:0 0 25px;display:grid;place-items:center;border:0;border-radius:6px;background:transparent;color:var(--b-muted);opacity:0}.builder-history-row:hover .builder-history-action,.builder-history-row.active .builder-history-action{opacity:1}.builder-history-action:hover{background:var(--b-line);color:var(--b-text)}.builder-history-action.danger:hover{color:#ff8a8a}.builder-history-item{display:flex;gap:9px;align-items:flex-start;text-align:left;padding:7px 8px;border:0;border-radius:7px;background:transparent;color:var(--b-soft);font-size:9px;line-height:1.4}.builder-history-item:hover,.builder-history-item.active{background:var(--b-panel2);color:var(--b-text)}.builder-history-item svg{flex-shrink:0;color:var(--b-muted);margin-top:1px}.builder-sidebar-bottom{margin-top:auto;display:grid;gap:8px}.builder-side-link{height:34px;display:flex;align-items:center;gap:9px;padding:0 9px;border:0;background:transparent;border-radius:7px;color:var(--b-muted);font-size:10px}.builder-side-link:hover{background:var(--b-panel2);color:var(--b-text)}.builder-profile{width:100%;text-align:left;border:0;border-top:1px solid var(--b-line);margin-top:9px;padding:13px 5px 0;display:flex;align-items:center;gap:9px;background:transparent}.builder-profile>div:nth-child(2){min-width:0;flex:1}.builder-profile b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.builder-avatar{width:29px;height:29px;display:grid;place-items:center;border-radius:50%;background:linear-gradient(140deg,#3d4eff,#26c9b5);color:#fff;font-weight:700;font-size:10px}.builder-profile b{display:block;font-size:10px}.builder-profile small{display:block;color:var(--b-muted);font-size:9px;margin-top:3px}
        .builder-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}.builder-topbar{height:58px;flex:0 0 58px;border-bottom:1px solid var(--b-line);display:flex;align-items:center;justify-content:space-between;padding:0 22px;background:color-mix(in srgb,var(--b-side) 84%,transparent)}.builder-top-left,.builder-top-right{display:flex;align-items:center;gap:13px}.builder-icon-btn{width:31px;height:31px;display:grid;place-items:center;border:1px solid transparent;background:transparent;color:var(--b-muted);border-radius:7px}.builder-icon-btn:hover{background:var(--b-panel2);border-color:var(--b-line);color:var(--b-text)}.builder-crumb{font-size:10px;color:var(--b-muted)}.builder-crumb strong{color:var(--b-text);font-weight:600}.builder-status{display:flex;align-items:center;gap:7px;border:1px solid var(--b-line);border-radius:20px;padding:6px 10px;color:var(--b-muted);font-size:9px}.builder-status i{width:6px;height:6px;border-radius:50%;background:#35c5a6;box-shadow:0 0 8px #35c5a677}
        .builder-content{flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) minmax(340px,36%);gap:0}.builder-chat{min-width:0;min-height:0;display:flex;flex-direction:column;border-right:1px solid var(--b-line)}.builder-chat-head{height:64px;flex:0 0 64px;display:flex;align-items:center;justify-content:space-between;padding:0 25px;border-bottom:1px solid var(--b-line)}.builder-chat-head h1{font-size:13px;font-weight:650;margin:0}.builder-chat-head p{font-size:9px;color:var(--b-muted);margin:4px 0 0}.builder-model-wrap{position:relative}.builder-model{height:31px;border:1px solid var(--b-line);background:var(--b-panel);border-radius:7px;padding:0 9px;display:flex;align-items:center;gap:7px;color:var(--b-soft);font-size:9px}.builder-model-menu{position:absolute;z-index:30;right:0;top:37px;width:190px;padding:6px;border:1px solid var(--b-line);border-radius:9px;background:var(--b-panel);box-shadow:0 15px 40px #0005}.builder-model-menu button{display:flex;width:100%;padding:9px;border:0;border-radius:6px;background:transparent;text-align:left;font-size:10px;color:var(--b-soft)}.builder-model-menu button:hover{background:var(--b-panel2)}
        .builder-thread{flex:1;min-height:0;overflow:auto;padding:30px clamp(20px,4vw,64px) 24px}.builder-welcome{max-width:720px;margin:7vh auto 0;text-align:center}.builder-welcome-icon{width:48px;height:48px;margin:0 auto 18px;border-radius:15px;display:grid;place-items:center;background:linear-gradient(145deg,#2538ed,#1b746d);color:#dffffa;box-shadow:0 12px 36px #283bff35}.builder-welcome h2{font-size:clamp(21px,2.5vw,29px);letter-spacing:-.7px;margin:0 0 10px;font-weight:650}.builder-welcome>p{max-width:520px;margin:0 auto;color:var(--b-muted);font-size:11px;line-height:1.7}.builder-examples{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px;margin:28px auto 0;max-width:650px;text-align:left}.builder-example{min-height:84px;padding:12px;border:1px solid var(--b-line);border-radius:10px;background:var(--b-panel);text-align:left;transition:border .15s,transform .15s}.builder-example:hover{border-color:#5868db;transform:translateY(-1px)}.builder-example-top{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:8px}.builder-example-top b{font-size:10px}.builder-example-top span{font-size:8px;color:var(--b-muted);border:1px solid var(--b-line);border-radius:20px;padding:3px 6px}.builder-example p{margin:0;color:var(--b-muted);font-size:9px;line-height:1.55}
        .builder-messages{max-width:820px;margin:0 auto;display:grid;gap:26px}.builder-message{display:flex;gap:10px;align-items:flex-start}.builder-message.user{flex-direction:row-reverse}.builder-message-avatar{width:27px;height:27px;flex:0 0 27px;display:grid;place-items:center;border-radius:9px;background:var(--b-panel2);border:1px solid var(--b-line);color:var(--b-mint)}.builder-message.user .builder-message-avatar{background:#2939bd;color:white;border-color:#4a5bff}.builder-message-body{max-width:min(86%,650px)}.builder-message.user .builder-message-body{text-align:right}.builder-message-meta{font-size:8px;color:var(--b-muted);margin:1px 0 6px}.builder-message-plan{line-height:1.55}.builder-requirement{padding:9px 0;border-top:1px solid var(--b-line)}.builder-requirement:first-of-type{border-top:0}.builder-requirement b{display:block;font-size:9px;color:var(--b-text);text-transform:capitalize}.builder-requirement p{font-size:9px;line-height:1.55;color:var(--b-muted);margin:4px 0 0}.builder-requirement a{display:inline-block;margin-top:5px;font-size:9px;color:var(--b-mint);text-decoration:underline}.builder-clarification-label{display:block;margin:12px 0 5px;font-size:9px;font-weight:650;color:var(--b-soft)}.builder-clarification-hint{font-size:8px;color:var(--b-muted);line-height:1.5;margin-top:6px}.builder-message-bubble{display:inline-block;padding:13px 16px;border:1px solid var(--b-line);border-radius:4px 12px 12px 12px;background:var(--b-panel);font-size:10px;line-height:1.7;text-align:left;white-space:pre-wrap;color:var(--b-soft)}.builder-message.user .builder-message-bubble{background:#1b2558;border-color:#3546a4;color:#f0f2ff;border-radius:12px 4px 12px 12px}.builder-message.error .builder-message-bubble{border-color:#69483c;background:#241915;color:#f0c5ad}.builder-message-plan{display:block;margin-top:9px;padding:9px;border:1px solid var(--b-line);border-radius:8px;color:var(--b-muted);font-size:9px}.builder-thinking{display:flex;align-items:center;gap:8px;color:var(--b-muted);font-size:9px;padding:4px 0}.builder-thinking .dots{display:flex;gap:3px}.builder-thinking i{width:4px;height:4px;background:var(--b-mint);border-radius:50%;animation:pulse 1s infinite alternate}.builder-thinking i:nth-child(2){animation-delay:.2s}.builder-thinking i:nth-child(3){animation-delay:.4s}@keyframes pulse{to{opacity:.25;transform:translateY(-2px)}}
        .builder-composer-wrap{padding:16px clamp(16px,3vw,48px) 18px;border-top:1px solid var(--b-line);background:var(--b-side)}.builder-composer{max-width:780px;margin:0 auto;border:1px solid #38456a;border-radius:13px;background:var(--b-panel);box-shadow:0 8px 28px #0002;overflow:hidden}.builder-composer:focus-within{border-color:#5968ff;box-shadow:0 0 0 3px #5968ff22}.builder-composer textarea{display:block;width:100%;min-height:58px;max-height:150px;resize:vertical;border:0;outline:0;background:transparent;padding:14px 15px 6px;color:var(--b-text);font-size:11px;line-height:1.6}.builder-composer textarea::placeholder{color:var(--b-muted)}.builder-composer-actions{display:flex;align-items:center;justify-content:space-between;padding:7px 9px 9px 12px}.builder-composer-hint{font-size:8px;color:var(--b-muted)}.builder-send{width:32px;height:32px;display:grid;place-items:center;border:0;border-radius:9px;background:var(--b-accent);color:white}.builder-send:disabled{opacity:.35;cursor:not-allowed}.builder-disclaimer{text-align:center;color:var(--b-muted);font-size:8px;margin-top:9px}
        .builder-workspace{min-width:0;min-height:0;display:flex;flex-direction:column;background:color-mix(in srgb,var(--b-panel) 40%,transparent)}.builder-workspace-head{height:64px;flex:0 0 64px;padding:0 17px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--b-line)}.builder-workspace-head h2{font-size:11px;margin:0}.builder-workspace-head p{font-size:8px;color:var(--b-muted);margin:4px 0 0}.builder-tabs{display:flex;gap:13px;height:100%}.builder-tabs button{position:relative;border:0;background:transparent;color:var(--b-muted);font-size:9px;padding:0 2px}.builder-tabs button.active{color:var(--b-text)}.builder-tabs button.active:after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:var(--b-mint)}.builder-workspace-body{flex:1;min-height:0;overflow:auto;padding:15px}.builder-canvas{min-height:270px;position:relative;overflow:hidden;border:1px solid var(--b-line);border-radius:10px;background-color:var(--b-bg);background-image:radial-gradient(var(--b-line) 1px,transparent 1px);background-size:18px 18px;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:22px 15px}.builder-canvas-empty{text-align:center;max-width:250px}.builder-canvas-empty>div{width:40px;height:40px;border:1px solid var(--b-line);background:var(--b-panel);border-radius:12px;display:grid;place-items:center;margin:0 auto 12px;color:var(--b-muted)}.builder-canvas-empty b{display:block;font-size:10px}.builder-canvas-empty p{font-size:9px;color:var(--b-muted);line-height:1.6;margin:7px 0 0}.builder-flow-nodes{width:100%;display:grid;gap:8px;max-width:310px}.builder-flow-node{position:relative;display:flex;align-items:center;gap:9px;padding:10px;border:1px solid var(--b-line);border-radius:9px;background:var(--b-panel);box-shadow:0 5px 16px #0002}.builder-flow-node-icon{width:27px;height:27px;border-radius:7px;background:#18302e;color:var(--b-mint);display:grid;place-items:center;flex-shrink:0}.builder-flow-node b{display:block;font-size:9px}.builder-flow-node small{display:block;color:var(--b-muted);font-size:8px;margin-top:3px}.builder-flow-node>span{margin-left:auto;color:var(--b-muted);font-size:8px}.builder-flow-arrow{text-align:center;height:7px;color:var(--b-muted);display:grid;place-items:center}.builder-graph-footer{display:flex;justify-content:space-between;align-items:center;margin-top:9px;color:var(--b-muted);font-size:8px}.builder-section-card{margin-top:13px;padding:13px;border:1px solid var(--b-line);border-radius:9px;background:var(--b-panel)}.builder-card-title{display:flex;align-items:center;justify-content:space-between;margin-bottom:11px}.builder-card-title b{font-size:10px}.builder-card-title span{font-size:8px;color:var(--b-muted)}.builder-integration{display:flex;align-items:center;gap:9px;padding:9px 0;border-top:1px solid var(--b-line)}.builder-integration:first-of-type{border-top:0}.builder-integration-icon{width:27px;height:27px;display:grid;place-items:center;border:1px solid var(--b-line);border-radius:7px;color:var(--b-soft)}.builder-integration b{display:block;font-size:9px}.builder-integration small{display:block;color:var(--b-muted);font-size:8px;margin-top:3px}.builder-integration-status{margin-left:auto;font-size:8px;color:#d9ae6e}.builder-integration-status.ok{color:var(--b-mint)}.builder-privacy{display:flex;gap:8px;align-items:flex-start;color:var(--b-muted);font-size:8px;line-height:1.6;margin-top:13px;padding:10px;border:1px solid var(--b-line);border-radius:8px}.builder-privacy svg{flex-shrink:0;color:var(--b-mint)}
        @media(max-width:1080px){.builder-content{grid-template-columns:minmax(0,1fr) 320px}.builder-sidebar{width:220px;flex-basis:220px}}
        @media(max-width:820px){.builder-sidebar{width:205px;flex-basis:205px}.builder-content{grid-template-columns:minmax(0,1fr)}.builder-workspace{display:none}.builder-chat{border-right:0}.builder-chat-head{padding:0 17px}}
        @media(max-width:560px){.builder-sidebar{position:absolute;z-index:40;top:0;bottom:0;left:0;width:min(82vw,280px);flex-basis:auto;box-shadow:15px 0 50px #0008}.builder-sidebar.closed{width:0}.builder-topbar{height:51px;flex-basis:51px;padding:0 10px}.builder-top-right .builder-status{display:none}.builder-chat-head{height:58px;flex-basis:58px;padding:0 12px}.builder-chat-head h1{font-size:12px}.builder-chat-head p{font-size:8px}.builder-model{max-width:112px;height:30px;font-size:8px;white-space:nowrap}.builder-model svg{flex-shrink:0}.builder-model-wrap{min-width:0}.builder-chat-head>div:first-child{min-width:0}.builder-chat-head{gap:8px}.builder-message-bubble{font-size:10px}.builder-history-item{font-size:9px}.builder-thread{padding:18px 12px}.builder-welcome{margin:5vh auto 0}.builder-welcome h2{font-size:22px}.builder-examples{grid-template-columns:1fr;gap:7px;margin-top:20px}.builder-example{min-height:68px}.builder-example:nth-child(n+4){display:none}.builder-composer-wrap{padding:9px 10px 11px}.builder-composer textarea{min-height:52px;font-size:11px}.builder-message-body{max-width:88%}.builder-crumb{font-size:9px}.builder-disclaimer{font-size:7px}}

/* AUTONOMIQ sidebar and WhatsApp connector refinements */
.builder-history-row{display:grid!important;grid-template-columns:minmax(0,1fr) 28px 28px;align-items:center;gap:2px;min-width:0}
.builder-history-row .builder-history-item{width:100%;min-width:0;min-height:42px;align-items:center;gap:8px;padding:7px 6px;font-size:10px;line-height:1.35}
.builder-history-item span{display:-webkit-box;min-width:0;overflow:hidden;text-overflow:ellipsis;-webkit-line-clamp:2;-webkit-box-orient:vertical;white-space:normal;overflow-wrap:anywhere}
.builder-history-action{width:28px;height:28px;flex:0 0 28px;opacity:1}
.integration-provider-icon.whatsapp{background:#102b25;color:#55e6a3;border-color:#28634e}
@media(max-width:820px){.builder-sidebar{width:min(82vw,290px);max-width:290px}.builder-sidebar.closed{width:0;max-width:0}.builder-history{max-height:42dvh}}
/* Chat-first builder and readable, contextual Gmail composer */
.builder-content{grid-template-columns:minmax(0,1fr)!important}
.builder-workspace{display:none!important}
.builder-chat{border-right:0!important}
.builder-thread{padding:30px clamp(18px,5vw,72px) 24px}
.builder-messages{max-width:860px;gap:22px}
.builder-message-body{max-width:min(92%,760px)}
.builder-message-bubble{font-size:14px;line-height:1.7;padding:14px 17px}
.builder-message-meta{font-size:10px}
.builder-requirement b{font-size:12px}
.builder-requirement p{font-size:12px;line-height:1.55}
.builder-clarification-label{font-size:12px}
.builder-composer{max-width:860px}
.builder-composer textarea{font-size:14px;min-height:66px}
.builder-composer-hint{font-size:10px}
.builder-disclaimer{font-size:9px}
.builder-gmail-compose,.builder-gmail-preview{margin-top:10px;padding:14px;border:1px solid var(--b-line);border-radius:12px;background:var(--b-panel);color:var(--b-text)}
.builder-gmail-compose-head{display:flex;justify-content:space-between;align-items:center;padding-bottom:10px;border-bottom:1px solid var(--b-line);font-size:13px;font-weight:700}
.builder-gmail-compose-head span{display:flex;align-items:center;gap:8px}
.builder-gmail-compose-head svg{color:#ea665a}
.builder-gmail-compose-head small{font-size:10px;color:var(--b-muted);font-weight:500}
.builder-gmail-field{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--b-line);font-size:12px}
.builder-gmail-field span{width:54px;flex:0 0 54px;color:var(--b-muted)}
.builder-gmail-field b{font-weight:500;overflow-wrap:anywhere}
.builder-gmail-edit-field{display:grid;gap:6px;padding:10px 0;border-bottom:1px solid var(--b-line);font-size:12px;color:var(--b-muted)}
.builder-gmail-edit-field input{width:100%;min-width:0;border:0;background:transparent;color:var(--b-text);font:inherit;outline:none;padding:3px 0}
.builder-gmail-edit-field input::placeholder{color:var(--b-muted)}\n.builder-gmail-edit-field select{width:100%;min-width:0;border:1px solid var(--b-line);border-radius:8px;background:var(--b-panel2);color:var(--b-text);padding:9px;font:inherit;font-size:12px}
.builder-gmail-body-label{display:block;margin:12px 0 6px;font-size:12px;color:var(--b-muted)}
.builder-gmail-compose textarea{width:100%;min-height:105px;resize:vertical;border:1px solid var(--b-line);border-radius:8px;background:var(--b-panel2);color:var(--b-text);padding:12px;font-size:14px;line-height:1.6;outline:none}
.builder-gmail-schedule{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}
.builder-gmail-schedule label{display:grid;gap:6px;font-size:11px;color:var(--b-muted)}
.builder-gmail-schedule select,.builder-gmail-schedule input{width:100%;min-width:0;border:1px solid var(--b-line);border-radius:8px;background:var(--b-panel2);color:var(--b-text);padding:9px;font-size:12px}
.builder-gmail-timezone{display:flex;align-items:center;gap:6px;margin-top:10px;color:var(--b-muted);font-size:11px}
.builder-gmail-preview-body{white-space:pre-wrap;line-height:1.65;padding:14px 0;font-size:13px;color:var(--b-soft)}
.builder-requirements-list{margin-bottom:8px}
.builder-dynamic-form{border:1px solid var(--b-line);border-radius:10px;padding:12px;background:var(--b-panel);margin-top:8px}
.builder-dynamic-form .builder-requirement{padding:7px 0;border-bottom:1px solid var(--b-line)}
.builder-dynamic-form .builder-requirement:last-of-type{border-bottom:0}
.builder-dynamic-form .builder-gmail-edit-field input,.builder-dynamic-form .builder-gmail-edit-field textarea{width:100%;min-width:0;border:1px solid var(--b-line);border-radius:8px;background:var(--b-panel2);color:var(--b-text);padding:10px;font:inherit;font-size:13px}
.builder-dynamic-form .builder-gmail-edit-field textarea{min-height:92px;resize:vertical}

@media(max-width:560px){.builder-thread{padding:18px 12px}.builder-message-bubble{font-size:13px}.builder-composer textarea{font-size:14px}.builder-gmail-schedule{grid-template-columns:1fr 1fr}.builder-message-body{max-width:92%}}
.builder-message-bubble{font-size:13px;line-height:1.65}.builder-message-meta{font-size:10px}.builder-gmail-approval-note{display:block;margin-top:10px;color:var(--b-muted);font-size:10px;line-height:1.5}.builder-gmail-timezone{flex-wrap:wrap;line-height:1.5}@media(max-width:560px){.builder-workspace{display:none!important}.builder-chat{flex:1;width:100%;min-width:0}.builder-message-bubble{font-size:13px;line-height:1.65}.builder-chat-head h1{font-size:14px}.builder-chat-head p{font-size:10px}.builder-history-item{font-size:11px}.builder-composer textarea{font-size:14px;min-height:64px}.builder-thread{padding:18px 14px}}

        /* AI Builder desktop workspace: calm, three-zone layout with readable live graph. */
        .builder-content{grid-template-columns:minmax(390px,1.08fr) minmax(370px,.92fr)!important;gap:0!important}
        .builder-sidebar{background:#0d1325!important;border-right:1px solid rgba(153,170,212,.13)!important;color:#e8edff}
        .builder-sidebar::-webkit-scrollbar,.builder-history::-webkit-scrollbar,.builder-thread::-webkit-scrollbar,.builder-workspace-body::-webkit-scrollbar{width:7px;height:7px}
        .builder-sidebar::-webkit-scrollbar-thumb,.builder-history::-webkit-scrollbar-thumb,.builder-thread::-webkit-scrollbar-thumb,.builder-workspace-body::-webkit-scrollbar-thumb{background:rgba(150,167,207,.25);border-radius:20px}
        .builder-sidebar::-webkit-scrollbar-track,.builder-history::-webkit-scrollbar-track,.builder-thread::-webkit-scrollbar-track,.builder-workspace-body::-webkit-scrollbar-track{background:transparent}
        .builder-chat{background:#0b1020!important;border-right:1px solid rgba(153,170,212,.13)!important}
        .builder-chat-head{padding:0 24px!important}
        .builder-chat-head h1{font-size:17px!important;letter-spacing:-.35px}
        .builder-chat-head p{font-size:11px!important}
        .builder-thread{padding:24px clamp(18px,3vw,38px) 20px!important}
        .builder-messages{max-width:790px!important;gap:19px!important}
        .builder-message-body{max-width:min(95%,700px)!important}
        .builder-message-bubble{font-size:13px!important;line-height:1.65!important;padding:12px 15px!important;border-radius:13px!important}
        .builder-composer-wrap{padding:14px 22px 15px!important;background:#0b1020!important;border-top:1px solid rgba(153,170,212,.13)!important}
        .builder-composer{max-width:790px!important;border:1px solid rgba(139,157,207,.26)!important;border-radius:15px!important;background:#121a30!important;box-shadow:0 12px 35px rgba(0,0,0,.22)!important}
        .builder-composer:focus-within{border-color:#6579ff!important;box-shadow:0 0 0 3px rgba(101,121,255,.13)!important}
        .builder-composer textarea{font-size:13px!important;min-height:74px!important;max-height:190px!important;padding:15px 16px 8px!important}
        .builder-composer-actions{padding:6px 10px 10px 14px!important}
        .builder-composer-hint,.builder-disclaimer{font-size:9px!important}
        .builder-icon-btn{color:#a9b5d5!important}
        .builder-icon-btn:hover{background:rgba(145,165,222,.1)!important;color:#fff!important}
        .builder-send{width:36px!important;height:36px!important;border-radius:11px!important}
        .builder-workspace{display:flex!important;background:#0e1528!important}
        .builder-workspace-head{height:70px!important;flex-basis:70px!important;padding:0 20px!important;background:#111a30!important}
        .builder-workspace-head h2{font-size:13px!important}
        .builder-workspace-head p{font-size:10px!important}
        .builder-tabs{gap:18px!important}
        .builder-tabs button{font-size:11px!important}
        .builder-workspace-body{padding:18px!important}
        .builder-canvas{min-height:340px!important;justify-content:flex-start!important;align-items:stretch!important;padding:22px!important;border-radius:14px!important;background-color:#0a1122!important;background-image:radial-gradient(rgba(133,154,208,.2) .8px,transparent .8px)!important;background-size:20px 20px!important}
        .builder-flow-nodes{max-width:100%!important;gap:6px!important}
        .builder-flow-node{padding:13px 14px!important;min-height:62px!important;border:1px solid rgba(130,151,207,.25)!important;border-radius:12px!important;background:linear-gradient(130deg,#17223d,#121b31)!important;box-shadow:0 7px 18px rgba(0,0,0,.18)!important}
        .builder-flow-node b{font-size:12px!important;color:#edf2ff!important}
        .builder-flow-node small{font-size:10px!important;color:#9eaccb!important}
        .builder-flow-node-icon{width:32px!important;height:32px!important;border-radius:9px!important;background:rgba(72,107,255,.17)!important;color:#9caeff!important}
        .builder-flow-arrow{height:21px!important;color:#7186bb!important}
        .builder-graph-footer{font-size:10px!important;margin-top:12px!important}
        .builder-section-card{padding:16px!important;border-radius:12px!important;background:#121b30!important}
        .builder-card-title b{font-size:12px!important}
        .builder-card-title span,.builder-integration small,.builder-integration-status{font-size:10px!important}
        .builder-integration{padding:12px 0!important}
        .builder-integration b{font-size:11px!important}
        .builder-privacy{font-size:10px!important;line-height:1.55!important}
        .builder-canvas-empty b{font-size:13px!important}
        .builder-canvas-empty p{font-size:11px!important}
        .builder-model{font-size:10px!important;height:34px!important;padding:0 11px!important}
        .builder-model-menu{z-index:100!important}
        .builder-message-plan{font-size:11px!important;line-height:1.55!important}
        .builder-gmail-compose{padding:16px!important;border-radius:13px!important;background:#121b30!important}
        .builder-gmail-compose-head{font-size:13px!important}
        .builder-gmail-edit-field,.builder-gmail-field{font-size:11px!important}
        @media(max-width:1100px){.builder-content{grid-template-columns:minmax(350px,1fr) minmax(320px,.9fr)!important}.builder-sidebar{width:218px!important;flex-basis:218px!important}}
        @media(max-width:820px){.builder-content{grid-template-columns:1fr!important}.builder-workspace{display:flex!important;min-height:420px!important;border-top:1px solid rgba(153,170,212,.13)}.builder-chat{min-height:590px!important}.builder-workspace-body{max-height:520px!important}.builder-sidebar{position:fixed!important;z-index:80!important;inset:0 auto 0 0!important;height:100dvh!important;width:min(82vw,290px)!important;max-width:290px!important;transform:translateX(-105%);transition:transform .22s ease!important}.builder-sidebar:not(.closed){transform:translateX(0)!important}.builder-sidebar.closed{width:min(82vw,290px)!important;max-width:290px!important;flex-basis:auto!important;transform:translateX(-105%)!important;overflow:hidden!important}}
        @media(max-width:560px){.builder-chat{min-height:590px!important}.builder-chat-head{height:60px!important;flex-basis:60px!important;padding:0 13px!important}.builder-chat-head h1{font-size:14px!important}.builder-chat-head p{font-size:9px!important}.builder-thread{padding:15px 12px!important}.builder-composer-wrap{padding:9px 10px 12px!important}.builder-composer textarea{font-size:14px!important;min-height:66px!important}.builder-workspace-head{height:62px!important;flex-basis:62px!important;padding:0 13px!important}.builder-workspace-body{padding:12px!important}.builder-canvas{min-height:285px!important;padding:14px!important}.builder-flow-node{min-height:57px!important;padding:10px!important}.builder-flow-node b{font-size:11px!important}.builder-flow-node small{font-size:9px!important}.builder-gmail-schedule{grid-template-columns:1fr!important}}

        .builder-plan-status{display:flex;align-items:center;gap:9px;flex-wrap:wrap;margin-top:13px;padding:10px 12px;border:1px solid rgba(133,153,205,.2);border-radius:9px;background:rgba(133,153,205,.06);font-size:10px;color:#dbe4ff}
        .builder-plan-status span{color:#9eaccb}
        .builder-plan-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}
        .builder-plan-actions button{border:1px solid rgba(127,149,220,.3);border-radius:9px;padding:9px 12px;background:#202e57;color:#f3f5ff;font-size:10px;font-weight:650;cursor:pointer}
        .builder-plan-actions button+button{background:linear-gradient(100deg,#3549da,#2639a8);border-color:rgba(106,128,255,.45)}
        .builder-plan-actions button:disabled{opacity:.5;cursor:not-allowed}

        @media(max-width:620px){
          .builder-root{height:auto;min-height:100dvh;overflow:visible}
          .builder-main{height:auto;min-height:100dvh;overflow:visible}
          .builder-content{display:flex;flex:0 0 auto;flex-direction:column;gap:0;min-height:0;overflow:visible}
          .builder-chat{height:calc(100dvh - 58px);min-height:calc(100dvh - 58px);flex:0 0 auto;border-right:0;border-bottom:1px solid var(--b-line)}
          .builder-workspace{width:100%;max-width:100%;min-height:420px;flex:0 0 auto;overflow:visible}
          .builder-workspace-body{overflow:visible;padding:12px 12px 26px}
          .builder-workspace-head{padding:0 12px;gap:8px}
          .builder-chat-head{padding:0 13px;gap:8px}
          .builder-chat-head h1{font-size:14px}
          .builder-chat-head p{font-size:9px;max-width:180px}
          .builder-model{max-width:112px;padding:0 6px;gap:4px;font-size:8px}
          .builder-topbar{padding:0 12px}
          .builder-top-right .builder-status{display:none}
          .builder-thread{max-height:none;padding:18px 12px 20px}
          .builder-message-body{max-width:calc(100% - 38px);min-width:0}
          .builder-message-bubble{max-width:100%;overflow-wrap:anywhere;word-break:break-word}
          .builder-composer-wrap{padding:10px 12px calc(12px + env(safe-area-inset-bottom))}
          .builder-composer textarea{font-size:12px;min-height:66px}
          .builder-tabs{gap:8px}
          .builder-canvas{min-height:220px;max-width:100%;overflow-x:hidden}
          .builder-flow-node{min-width:0;width:100%}
          .builder-flow-node>div{min-width:0}
          .builder-integration{min-width:0}
          .builder-integration small{overflow-wrap:anywhere}
          .builder-graph-footer{flex-wrap:wrap}
        }
        @media(max-width:360px){
          .builder-chat-head{padding:0 9px}
          .builder-chat-head h1{font-size:13px}
          .builder-chat-head p{max-width:135px}
          .builder-thread{padding-left:9px;padding-right:9px}
          .builder-message{gap:7px}
          .builder-message-body{max-width:calc(100% - 34px)}
          .builder-composer-wrap{padding-left:9px;padding-right:9px}
          .builder-workspace-head{padding:0 9px}
        }
      `}</style>

      {sidebarOpen && <button type="button" className="builder-sidebar-backdrop" aria-label="Close conversation history" onClick={() => setSidebarOpen(false)} />}
      <aside className={`builder-sidebar ${sidebarOpen ? "" : "closed"}`}>
        <div className="builder-brand"><div className="builder-brand-mark"><Sparkles size={18}/></div><div><b>AUTONOMIQ</b><small>INTELLIGENCE</small></div></div>
        <button className="builder-new" onClick={newChat}><Plus size={15}/> New conversation</button>
        <label className="builder-search"><Search size={14}/><input value={historySearch} onChange={e=>setHistorySearch(e.target.value)} placeholder="Search conversations"/></label>
        <div className="builder-section-label">RECENT CONVERSATIONS</div>
        <div className="builder-history">
          {historyLoading ? <div style={{padding:"10px 8px",fontSize:9,color:"var(--b-muted)"}}>Loading history…</div> : conversations.filter(c => c.title.toLowerCase().includes(historySearch.toLowerCase())).length === 0 ? <div style={{padding:"10px 8px",fontSize:9,color:"var(--b-muted)"}}>No saved conversations yet.</div> :
            conversations.filter(c => c.title.toLowerCase().includes(historySearch.toLowerCase())).map(item=><div key={item.id} className={"builder-history-row " + (conversationId===item.id?"active":"")}><button className="builder-history-item" onClick={()=>void openConversation(item.id)}><MessageSquare size={13}/><span>{item.title}</span></button><button className="builder-history-action" title="Rename" onClick={()=>void renameConversation(item)}><MoreHorizontal size={13}/></button><button className="builder-history-action danger" title="Delete" onClick={()=>void deleteConversation(item)}><Trash2 size={13}/></button></div>)}
        </div>
        <div className="builder-sidebar-bottom">
          <button className="builder-side-link" onClick={()=>router.push("/")}><LayoutDashboard size={14}/> Workspace home</button>
          <button className="builder-side-link" onClick={()=>setTheme(theme==="dark"?"light":"dark")}>{theme==="dark"?<Sun size={14}/>:<Moon size={14}/>} Switch appearance</button>
          <button className="builder-side-link" onClick={()=>setSidebarOpen(false)}><PanelLeftClose size={14}/> Collapse sidebar</button>
          <button className="builder-profile" type="button" onClick={()=>router.push("/")} aria-label="Open workspace home"><div className="builder-avatar">{accountLabel.charAt(0).toUpperCase()}</div><div><b>{accountLabel.length>23?accountLabel.slice(0,23)+"…":accountLabel}</b><small>Personal workspace · Account</small></div><ChevronRight size={15} color="var(--b-muted)"/></button>
        </div>
      </aside>

      <section className="builder-main">
        <header className="builder-topbar">
          <div className="builder-top-left">
            <button className="builder-icon-btn" aria-label="Toggle sidebar" onClick={()=>setSidebarOpen(v=>!v)}>{sidebarOpen?<PanelLeftClose size={16}/>:<Menu size={17}/>}</button>
            <div className="builder-crumb">AUTONOMIQ <ChevronRight size={11} style={{display:"inline",verticalAlign:"middle",margin:"0 5px"}}/> <strong>AI Builder</strong></div>
          </div>
          <div className="builder-top-right">
            <div className="builder-status"><i/> Workspace connected</div>
            <button className="builder-icon-btn" aria-label="Help"><CircleHelp size={16}/></button><button className="builder-icon-btn" aria-label="Sign out" title="Sign out" onClick={signOut}><LogOut size={16}/></button>
          </div>
        </header>

        <div className="builder-content">
          <section className="builder-chat">
            <div className="builder-chat-head">
              <div><h1>AI Automation Builder</h1><p>Describe what you want. AUTONOMIQ helps you build it.</p></div>
              <div className="builder-model-wrap">
                <button className="builder-model" onClick={()=>setShowModelMenu(v=>!v)}><Sparkles size={12}/>{model==="auto"?"Auto model":model==="reasoning"?"Reasoning":"Fast"}<ChevronDown size={12}/></button>
                {showModelMenu && <div className="builder-model-menu">
                  <button onClick={()=>{setModel("auto");setShowModelMenu(false)}}><Sparkles size={13}/> Auto (recommended)</button>
                  <button onClick={()=>{setModel("reasoning");setShowModelMenu(false)}}><Zap size={13}/> Best reasoning</button>
                  <button onClick={()=>{setModel("fast");setShowModelMenu(false)}}><Clock3 size={13}/> Fastest available</button>
                </div>}
              </div>
            </div>

            <div className="builder-thread" id="builder-thread" ref={threadRef} onScroll={(event) => { const el = event.currentTarget; shouldAutoScrollRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120; }}>
              {messages.length===0 ? <div className="builder-welcome">
                <div className="builder-welcome-icon"><Sparkles size={23}/></div>
                <h2>What can I help you automate?</h2>
                <p>Describe the outcome in plain language. I’ll help break it into triggers, actions and connections, then prepare a workflow for review.</p>
                {showExamples && <div className="builder-examples">{examples.map(item=><button key={item.title} className="builder-example" onClick={()=>setPrompt(item.prompt)}>
                  <div className="builder-example-top"><b>{item.icon} &nbsp;{item.title}</b><span>{item.tag}</span></div><p>{item.prompt}</p>
                </button>)}</div>}
              </div> : <div className="builder-messages">
                {messages.map(m=><article id={`message-${m.id}`} key={m.id} className={`builder-message ${m.role} ${m.error?"error":""}`}>
                  <div className="builder-message-avatar">{m.role==="user"?<span style={{fontSize:9,fontWeight:700}}>YOU</span>:<Bot size={15}/>}</div>
                  <div className="builder-message-body"><div className="builder-message-meta">{m.role==="user"?"You":"AUTONOMIQ"} · {m.time}</div><div className="builder-message-bubble">{emailDraftForMessage(messages,m) ? "Complete the email details below in one step." : m.text}</div>
                    {m.jobId && m.requirements && !messages.slice(messages.findIndex(x=>x.id===m.id)+1).some(x=>x.role==="user") && <div className="builder-message-plan">
                      {emailDraftForMessage(messages,m) ? <>
                        <div className="builder-gmail-compose">
                          <div className="builder-gmail-compose-head"><span><Mail size={15}/> Compose email</span><small>Gmail format</small></div>
                          <div className="builder-gmail-field"><span>From</span><b>{accountLabel}</b></div>
                          <label className="builder-gmail-edit-field">To
                            <input type="email" required autoComplete="email" value={emailRecipients[m.jobId]??emailDraftForMessage(messages,m)!.to??""} onChange={e=>setEmailRecipients(old=>({...old,[m.jobId!]:e.target.value}))} placeholder="recipient@example.com"/>
                          </label>
                          <label className="builder-gmail-edit-field">Subject
                            <input required value={emailSubjects[m.jobId]??emailDraftForMessage(messages,m)!.subject??"Message from AUTONOMIQ"} onChange={e=>setEmailSubjects(old=>({...old,[m.jobId!]:e.target.value}))} placeholder="Email subject"/>
                          </label>
                          <label className="builder-gmail-body-label" htmlFor={`clarification-\${m.jobId}`}>Message</label>
                          <textarea required id={`clarification-\${m.jobId}`} aria-label="Email message" value={clarificationAnswers[m.jobId]??emailDraftForMessage(messages,m)!.body??""} onChange={e=>setClarificationAnswers(old=>({...old,[m.jobId!]:e.target.value}))} placeholder="Write your email message…" />
                          <div className="builder-gmail-schedule">
                            <label>When should it send?
                              <select value={emailSchedules[m.jobId]||emailDraftForMessage(messages,m)!.schedule||"now"} onChange={e=>setEmailSchedules(old=>({...old,[m.jobId!]:e.target.value}))}>
                                <option value="now">Send now</option><option value="once">Schedule once</option><option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option><option value="monthly">Every month</option>
                              </select>
                            </label>
                            {(emailSchedules[m.jobId]||emailDraftForMessage(messages,m)!.schedule||"now")!=="now" && <label>Time
                              <input type="time" required value={emailTimes[m.jobId]??emailDraftForMessage(messages,m)!.time??""} onChange={e=>setEmailTimes(old=>({...old,[m.jobId!]:e.target.value}))}/>
                            </label>}
                          </div>
                          {(emailSchedules[m.jobId]||emailDraftForMessage(messages,m)!.schedule||"now")==="once" && <label className="builder-gmail-edit-field">Date
                            <input type="date" required min={new Intl.DateTimeFormat("en-CA",{timeZone:emailTimezones[m.jobId]||emailDraftForMessage(messages,m)!.timezone||"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date())} value={emailDates[m.jobId]??emailDraftForMessage(messages,m)!.date??""} onChange={e=>setEmailDates(old=>({...old,[m.jobId!]:e.target.value}))}/>
                          </label>}
                          {(emailSchedules[m.jobId]||emailDraftForMessage(messages,m)!.schedule||"now")!=="now" && <label className="builder-gmail-edit-field">Timezone
                            <select value={emailTimezones[m.jobId]||emailDraftForMessage(messages,m)!.timezone||"Asia/Kolkata"} onChange={e=>setEmailTimezones(old=>({...old,[m.jobId!]:e.target.value}))}>
                              <option value="Asia/Kolkata">India Standard Time (IST)</option><option value="UTC">UTC</option><option value="Asia/Dubai">Gulf Standard Time (GST)</option><option value="Europe/London">United Kingdom</option><option value="America/New_York">Eastern Time (US)</option><option value="America/Los_Angeles">Pacific Time (US)</option>
                            </select>
                          </label>}
                        </div>
                      </> : <>
                        {(() => {
                          const form = dynamicClarificationForMessage(messages,m);
                          const values = dynamicClarificationAnswers[m.jobId!] || {};
                          return <div className="builder-dynamic-form">
                            <div className="builder-gmail-compose-head"><span><MessageSquare size={15}/> {form?.channel || "Complete details"}</span><small>One-step setup</small></div>
                            {m.requirements.map((item,i)=><div key={i} className="builder-requirement"><p>{requirementDetail(item)}</p>{item.helpUrl && <a href={item.helpUrl}>Open setup guide</a>}</div>)}
                            {(form?.fields || []).map(field=><label className="builder-gmail-edit-field" key={field.key}>{field.label}{field.required ? " *" : ""}
                              {field.type === "textarea" ? <textarea required={field.required} value={values[field.key]||""} onChange={e=>setDynamicClarificationAnswers(old=>({...old,[m.jobId!]:{...(old[m.jobId!]||{}),[field.key]:e.target.value}}))} placeholder={field.placeholder}/> : <input type={field.type} required={field.required} value={values[field.key]||""} onChange={e=>setDynamicClarificationAnswers(old=>({...old,[m.jobId!]:{...(old[m.jobId!]||{}),[field.key]:e.target.value}}))} placeholder={field.placeholder}/> }
                            </label>)}
                            {form?.scheduled && <>
                              <div className="builder-gmail-schedule">
                                <label>Repeat
                                  <select value={emailSchedules[m.jobId]||"once"} onChange={e=>setEmailSchedules(old=>({...old,[m.jobId!]:e.target.value}))}>
                                    <option value="now">Send now</option><option value="once">One time</option><option value="daily">Every day</option><option value="weekdays">Weekdays</option><option value="weekly">Every week</option><option value="monthly">Every month</option>
                                  </select>
                                </label>
                                {(emailSchedules[m.jobId]||"once")!=="now" && <label>Time
                                  <input type="time" required value={emailTimes[m.jobId]||""} onChange={e=>setEmailTimes(old=>({...old,[m.jobId!]:e.target.value}))}/>
                                </label>}
                              </div>
                              {(emailSchedules[m.jobId]||"once")==="once" && <label className="builder-gmail-edit-field">Date
                                <input type="date" required min={new Date().toLocaleDateString("en-CA")} value={emailDates[m.jobId]||""} onChange={e=>setEmailDates(old=>({...old,[m.jobId!]:e.target.value}))}/>
                              </label>}
                              {(emailSchedules[m.jobId]||"once")!=="now" && <label className="builder-gmail-edit-field">Timezone
                                <select value={emailTimezones[m.jobId]||"Asia/Kolkata"} onChange={e=>setEmailTimezones(old=>({...old,[m.jobId!]:e.target.value}))}>
                                  <option value="Asia/Kolkata">India Standard Time (IST)</option><option value="UTC">UTC</option><option value="Asia/Dubai">Gulf Standard Time</option><option value="Europe/London">United Kingdom</option><option value="America/New_York">Eastern Time (US)</option><option value="America/Los_Angeles">Pacific Time (US)</option>
                                </select>
                              </label>}
                            </>}
                            <div className="builder-clarification-hint">{(m.requirements || []).some(item => item.type === "integration_permission") ? "Reconnect Google in Integrations and grant Gmail read access, then select Continue. Never enter passwords or tokens here." : "Only enter task details. Keep passwords, API keys and access tokens in secure Integrations."}</div>
                          </div>;
                        })()}
                      </>}
                      {true && <>
                        {m.requirements?.some(item => ["integration","integration_permission","model_provider"].includes(String(item.type))) && <a href="/integrations" style={{display:"inline-flex",marginTop:8,fontSize:11,color:"var(--b-mint)",textDecoration:"underline"}}>Open Integrations</a>}
                        <button type="button" disabled={busy||resumingJobId===m.jobId||(emailDraftForMessage(messages,m) ? !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((emailRecipients[m.jobId]??emailDraftForMessage(messages,m)!.to??"").trim()) || !(clarificationAnswers[m.jobId]??emailDraftForMessage(messages,m)!.body??"").trim() || ((emailSchedules[m.jobId]??emailDraftForMessage(messages,m)!.schedule??"now")!=="now" && !(emailTimes[m.jobId]??emailDraftForMessage(messages,m)!.time??"")) || ((emailSchedules[m.jobId]??emailDraftForMessage(messages,m)!.schedule??"now")==="once" && !(emailDates[m.jobId]??emailDraftForMessage(messages,m)!.date??"")) : (()=>{const form=dynamicClarificationForMessage(messages,m);const values=dynamicClarificationAnswers[m.jobId!]||{};return form ? form.fields.some(field=>field.required&&!String(values[field.key]||"").trim()) || (form.scheduled&&( (emailSchedules[m.jobId]||"once")!=="now" && (!(emailTimes[m.jobId]||"") || ((emailSchedules[m.jobId]||"once")==="once"&&!(emailDates[m.jobId]||""))))) : !(clarificationAnswers[m.jobId]||"").trim();})())} onClick={()=>void resumeClarification(m.jobId!)} style={{display:"block",marginTop:10,border:0,borderRadius:8,padding:"10px 15px",background:"var(--b-accent)",color:"#fff",fontSize:12,fontWeight:700}}>{resumingJobId===m.jobId?"Resuming…":"Continue"}</button>
                      </>}
                    </div>}
                    {m.plan && <div className="builder-message-plan">
                      {m.plan!.emailDraft && !m.jobId && <div className="builder-gmail-preview">
                        <div className="builder-gmail-compose-head"><span><Mail size={15}/> Gmail draft</span><small>Ready to review</small></div>
                        <div className="builder-gmail-field"><span>From</span><b>{accountLabel}</b></div>
                        <div className="builder-gmail-field"><span>To</span><b>{m.plan!.emailDraft.to}</b></div>
                        <div className="builder-gmail-field"><span>Subject</span><b>{m.plan!.emailDraft.subject}</b></div>
                        <div className="builder-gmail-preview-body">{m.plan!.emailDraft.body}</div>
                        <div className="builder-gmail-timezone"><Clock3 size={12}/> {m.plan!.emailDraft.schedule==="now"?"Send immediately after approval":`${m.plan!.emailDraft.schedule} · ${m.plan!.emailDraft.date||""} · ${m.plan!.emailDraft.time} · ${m.plan!.emailDraft.timezone}`}</div>{m.plan!.emailDraft.attachments?.length ? <div className="builder-gmail-timezone"><FileText size={12}/> {m.plan!.emailDraft.attachments.map(a=>a.fileName||"Attachment").join(", ")}</div> : null}<small className="builder-gmail-approval-note">Review this draft. AUTONOMIQ will not send it until you approve.</small>
                      </div>}
                      {m.plan!.status === "needs_input" ? <div className="builder-plan-status"><b>{m.requirements?.some(item => ["integration","integration_permission","model_provider"].includes(String(item.type))) ? "Connection or permission required" : m.requirements?.some(item => item.type === "approval" || /approval.?gated|requires? approval/i.test(String(typeof item === "string" ? item : item.message || item.reason || ""))) ? "Approval required" : "Additional information required"}</b><span>{(m.requirements || []).map(requirementDetail).join(" ") || m.text}</span></div> : <div className="builder-plan-status">
                        <b>{m.plan!.steps?.length||0} workflow steps</b>
                        <span>{m.plan!.integrations?.length||0} connected services detected</span>
                      </div>}
                      {m.plan!.draftId && <div className="builder-plan-actions">
                        <button type="button" disabled={accepting||m.plan!.accepted} onClick={()=>void acceptDraft(false,false,m.plan!)}>{accepting?"Saving…":m.plan!.accepted?"Saved to Workflows":"Save workflow draft"}</button>
                        <button type="button" disabled={accepting||m.plan!.activated} onClick={()=>void acceptDraft(true,Boolean(m.plan!.emailDraft&&m.plan!.emailDraft.schedule==="now"),m.plan!)}>{accepting?"Publishing…":m.plan!.activated?(m.plan!.emailDraft?"Approved & scheduled":"Published & active"):m.plan!.emailDraft?(m.plan!.emailDraft.schedule==="now"?"Approve & send email":"Approve & schedule email"):"Publish & activate workflow"}</button>
                      </div>}

                    </div>}
                    {m.role==="user" && <button onClick={()=>void copyPrompt(m.text)} style={{marginTop:5,fontSize:8,color:"var(--b-muted)",background:"transparent",border:0}}>{copied?"Copied":"Copy prompt"}</button>}
                  </div>
                </article>)}
                {busy && <div className="builder-message"><div className="builder-message-avatar"><Bot size={15}/></div><div className="builder-message-body"><div className="builder-message-meta">AUTONOMIQ · working</div><div className="builder-thinking"><span className="dots"><i/><i/><i/></span>{phase}</div></div></div>}
              </div>}
            </div>

            <div className="builder-composer-wrap">
              <form className="builder-composer" onSubmit={submit}>
                <textarea value={prompt} onChange={e=>setPrompt(e.target.value)} onKeyDown={onComposerKey} placeholder="Describe any task or automation. You can also use your voice…" aria-label="Describe an automation" />
                <div className="builder-composer-actions">
                  <span className="builder-composer-hint">Enter to send · Shift + Enter for a new line</span>
                  <div style={{display:"flex",gap:7,alignItems:"center"}}>
                    <button type="button" className="builder-icon-btn" onClick={()=>void exportArtifact("pdf")} disabled={artifactBusy||messages.length===0} title="Generate PDF" aria-label="Generate PDF"><FileDown size={16}/></button>
                    <button type="button" className="builder-icon-btn" onClick={()=>void exportArtifact("docx")} disabled={artifactBusy||messages.length===0} title="Generate Word document" aria-label="Generate DOCX"><FileText size={16}/></button>
                    <button type="button" className="builder-icon-btn" onClick={toggleVoiceInput} disabled={transcribing} title={listening?"Stop recording":transcribing?"Transcribing voice":"Start voice recording"} aria-label={listening?"Stop recording":transcribing?"Transcribing voice":"Start voice recording"} style={{color:listening?"#ff7777":"var(--b-mint)"}}>{transcribing?<Loader2 size={16} className="animate-spin"/>:listening?<MicOff size={16}/>:<Mic size={16}/>}</button>
                    <button className="builder-send" type="submit" disabled={!prompt.trim()||busy||listening||transcribing} aria-label="Send message">{busy?<Loader2 size={15} className="animate-spin"/>:<Send size={15}/>}</button>
                  </div>
                </div>
              </form>
              {speechError && <div role="status" style={{maxWidth:860,margin:"7px auto 0",fontSize:11,color:"#e9a89a"}}>{speechError}</div>}
              {listening && <div role="status" style={{maxWidth:860,margin:"7px auto 0",fontSize:11,color:"var(--b-mint)"}}>Listening… speak naturally. AUTONOMIQ will stop after a short pause, or tap the microphone to stop now.</div>}
              {transcribing && <div role="status" style={{maxWidth:860,margin:"7px auto 0",fontSize:11,color:"var(--b-mint)"}}>Transcribing your voice… the recording is sent securely to Groq and is not stored by AUTONOMIQ.</div>}
              <div className="builder-disclaimer">AUTONOMIQ prepares tasks for review. External actions require explicit approval before execution.</div>
            </div>
          </section>

          <aside className="builder-workspace">
            <div className="builder-workspace-head"><div><h2>Build workspace</h2><p>{latestPlan?"Workflow plan preview":"Your workflow will appear here"}</p></div><div className="builder-tabs"><button className={activeTab==="workflow"?"active":""} onClick={()=>setActiveTab("workflow")}>Workflow</button><button className={activeTab==="activity"?"active":""} onClick={()=>setActiveTab("activity")}>Activity</button></div></div>
            <div className="builder-workspace-body">
              {activeTab==="workflow" ? <>
                <div className="builder-canvas">
                  {latestPlan?.steps?.length ? <div className="builder-flow-nodes">{latestPlan.steps.map((step,i)=><div key={step.id||i}>
                    <div className="builder-flow-node"><div className="builder-flow-node-icon">{i===0?<Zap size={14}/>:i===latestPlan.steps!.length-1?<CheckCircle2 size={14}/>:<Workflow size={14}/>}</div><div><b>{step.title||`Workflow step ${i+1}`}</b><small>{step.description||step.kind||"Action"}</small></div><span>{step.kind||"STEP"}</span></div>
                    {i<latestPlan.steps!.length-1 && <div className="builder-flow-arrow"><ArrowDown size={12}/></div>}
                  </div>)}</div> : <div className="builder-canvas-empty"><div><Workflow size={19}/></div><b>Workflow canvas</b><p>Start with a prompt. Your workflow structure and connected steps will be previewed here.</p></div>}
                </div>
                <div className="builder-graph-footer"><span><Layers3 size={11} style={{display:"inline",verticalAlign:"middle",marginRight:4}}/>{latestPlan?.steps?.length||0} nodes</span><span>{latestPlan?.workflow?.edges?.length||0} connections</span></div>
                <div className="builder-section-card"><div className="builder-card-title"><b>Connections</b><span>{latestPlan?.integrations?.length||0} detected</span></div>
                  {latestPlan?.integrations?.length ? latestPlan.integrations.map(item=><div className="builder-integration" key={item.name}><div className="builder-integration-icon"><Globe2 size={13}/></div><div><b>{item.name}</b><small>{item.reason||"Required for this workflow"}</small></div><span className={`builder-integration-status ${item.connected?"ok":""}`}>{item.connected?"Connected":"Needs setup"}</span></div>) :
                  <div style={{fontSize:9,color:"var(--b-muted)",lineHeight:1.6}}>Required app connections will be listed here when a workflow is planned.</div>}
                </div>
                <div className="builder-privacy"><ShieldCheck size={14}/> Credentials are handled through secure connection flows. Never share API keys or passwords in the conversation.</div>
              </> : <div className="builder-section-card" style={{marginTop:0}}><div className="builder-card-title"><b>Task activity</b><span>{busy?"In progress":"Idle"}</span></div>
                {(busy?phases:[ "Waiting for your automation request" ]).map((p,i)=><div className="builder-integration" key={p}><div className="builder-integration-icon">{busy&&i===phases.indexOf(phase)?<Loader2 size={13}/>:<Check size={13}/>}</div><div><b>{p}</b><small>{busy&&i===phases.indexOf(phase)?"Working on this step":"Pending planner service connection"}</small></div></div>)}
                <div className="builder-privacy"><Activity size={14}/> This panel reflects frontend task state. Live execution telemetry will appear after the planner and workflow runtime are connected.</div>
              </div>}
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}
