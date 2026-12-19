/* oxlint-disable react-perf/jsx-no-new-function-as-prop, react-perf/jsx-no-new-object-as-prop */
import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { KeyRound, LockKeyhole, ArrowUp } from "lucide-react";
import { BitwardenPicker } from "../../client/picker.tsx";
import { scene } from "./sdk.js";
import firecrawlResult from "../../assets/first-approved-action-poster.png";
import "./style.css";
const theme = {
  colors: {
    surface0: "#101e1a",
    surface1: "#182822",
    surface2: "#233d31",
    border: "#829b90",
    foreground: "#f4faf8",
    foregroundMuted: "#b5c8c3",
    accent: "#c8fc96",
    accentForeground: "#142112",
    statusSuccess: "#a7e6b9",
    statusDanger: "#ffb4a9",
  },
};
const scenes = {
  onboarding: [
    "00 / Start here",
    "Your first approved action",
    "The expanded picker plays a walkthrough instead of listing secrets.",
  ],
  setup: ["00 / Start here", "Connect Firecrawl", "Get an API key and configure the action."],
  "firecrawl-review": [
    "01 / Review a request",
    "Approve the search. Keep the key.",
    "Review the exact Firecrawl query and destination before approving one use.",
  ],
  "firecrawl-result": [
    "02 / See the reply",
    "Get an answer, not an API key.",
    "The agent replies in Paseo chat. Only the sample Bitwarden record ID appears in your message.",
  ],
  review: [
    "01 / Review a request",
    "Approve the request. Keep the key.",
    "Check the destination and credential name. Approve a single use in this chat, or deny it.",
  ],
  result: [
    "02 / See what happened",
    "See the outcome, not the credential.",
    "The receipt shows the HTTP status. The credential value stays out of the chat.",
  ],
  apps: [
    "04 / Sign in to apps",
    "Connect apps in your browser.",
    "Find apps like Google Sheets or Gmail. Sign-in does not give your agent access.",
  ],
  "app-connected": [
    "05 / Check the connection",
    "Confirm sign-in before you start.",
    "Check that the app is connected. Agent access still needs to be configured separately.",
  ],
  connect: [
    "07 / Connect Bitwarden",
    "Connect your vault outside chat.",
    "Use a read-only Bitwarden Secrets Manager token in the dedicated, masked setup field.",
  ],
  search: [
    "06 / Find a secret",
    "Search by name or ID.",
    "Pick a record to add its ID to the draft. Its name and value are not pasted into chat.",
  ],
  draft: [
    "03 / Reference a secret",
    "Share a reference, not a key.",
    "The draft gets a Bitwarden record ID. You decide whether to send it.",
  ],
};
function Preview() {
  const [label, title, description] = scenes[scene];
  const startingDraft = {
    draft: "Check my GitHub connection.",
    onboarding: "Find Paseo plugin documentation with Firecrawl",
  };
  const [draft, setDraft] = useState(startingDraft[scene] ?? "");
  const [open, setOpen] = useState(true);
  const request = scene === "review" || scene === "result" || scene === "firecrawl-review";
  return (
    <main>
      <div className="caption">
        <div className="brand">
          <LockKeyhole size={20} /> PASEO SECRET PASS
        </div>
        <div className="copy">
          <div className="eyebrow">{label}</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        <div className="sample">PRODUCT PREVIEW · SAMPLE DATA</div>
      </div>
      {scene === "firecrawl-result" ? (
        <div className="chat-preview">
          <img
            alt="Fictional Paseo chat showing the sample Bitwarden record ID and the agent’s Firecrawl reply"
            src={firecrawlResult}
          />
        </div>
      ) : (
        <div className="app">
          <div className="bar">
            <i />
            <i />
            <i />
            <span>Demo workspace</span>
          </div>
          <div className="messages">
            {request && (
              <>
                <div className="message">
                  {scene === "firecrawl-review"
                    ? "Find Paseo plugin documentation with Firecrawl."
                    : "Check my GitHub connection."}
                </div>
                {scene === "result" && (
                  <div className="reply">The GitHub account check returned HTTP 200.</div>
                )}
              </>
            )}
          </div>
          <div className="compose-wrap">
            {open && (
              <div className="panel">
                <BitwardenPicker
                  context="agent"
                  agentId="demo"
                  host={{ id: "demo" }}
                  theme={theme}
                  layout={{ compact: false, platform: "web" }}
                  findComposer={() => ({ prompt: draft, setPrompt: setDraft })}
                  close={() => setOpen(false)}
                />
              </div>
            )}
            <div className="compose">
              <div className={draft ? "draft" : "placeholder"}>
                {draft || "Message your agent…"}
              </div>
              <div className="tools">
                <button type="button" onClick={() => setOpen(!open)}>
                  <KeyRound size={15} />{" "}
                  {scene === "review" || scene === "firecrawl-review"
                    ? "Secrets · Approval needed"
                    : "Secrets & sign-in"}
                </button>
                <ArrowUp size={18} />
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
createRoot(document.getElementById("root")).render(<Preview />);
