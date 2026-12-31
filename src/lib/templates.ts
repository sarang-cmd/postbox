// Email templates that match the Postbox palette and type. No external images, no tracking,
// no scripts. Each HTML template carries light styles plus a prefers-color-scheme dark theme.
// The site fonts are served from public/fonts and declared with absolute @font-face URLs so both
// the preview frames and sent mail can load them. Placeholders sit in [square brackets].

export const TEMPLATE_FONT_BASE = "https://postbox-mcp.vercel.app/fonts/";

const FONT_FACES = `  @font-face { font-family: 'Instrument Sans'; font-style: normal; font-weight: 400 700; font-display: swap; src: url('${TEMPLATE_FONT_BASE}instrument-sans-latin.woff2') format('woff2'); }
  @font-face { font-family: 'Instrument Serif'; font-style: normal; font-weight: 400; font-display: swap; src: url('${TEMPLATE_FONT_BASE}instrument-serif-latin.woff2') format('woff2'); }
  @font-face { font-family: 'Instrument Serif'; font-style: italic; font-weight: 400; font-display: swap; src: url('${TEMPLATE_FONT_BASE}instrument-serif-latin-italic.woff2') format('woff2'); }
  @font-face { font-family: 'JetBrains Mono'; font-style: normal; font-weight: 100 800; font-display: swap; src: url('${TEMPLATE_FONT_BASE}jetbrains-mono-latin.woff2') format('woff2'); }
`;

export type EmailTemplate = {
  id: string;
  name: string;
  summary: string;
  subject: string;
  purpose: string;
  change: string[];
  send: string;
  html: string | null;
  text: string;
};

function emailShell(subject: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${subject}</title>
<style>
${FONT_FACES}  body { margin: 0; padding: 0; width: 100% !important; background: #f1ede4; }
  table { border-collapse: collapse; }
  .pb-bg { background: #f1ede4; }
  .pb-card { background: #fffdf8; border: 1px solid #e2dcd0; }
  .pb-ink { color: #16181c; }
  .pb-text { color: #34383f; }
  .pb-muted { color: #6b6f77; }
  .pb-line { border-top: 1px solid #e2dcd0; }
  .pb-accent { background: #c8421c; }
  .pb-accent-text { color: #c8421c; }
  .pb-link { color: #c8421c; text-decoration: underline; }
  .pb-btn { background: #c8421c; }
  .pb-btn a { color: #fffaf5 !important; text-decoration: none; }
  .pb-serif { font-family: 'Instrument Serif', Georgia, 'Times New Roman', serif; }
  .pb-sans { font-family: 'Instrument Sans', 'Helvetica Neue', Arial, sans-serif; }
  .pb-mono { font-family: 'JetBrains Mono', ui-monospace, 'SFMono-Regular', Menlo, monospace; }
  @media (prefers-color-scheme: dark) {
    body, .pb-bg { background: #0a0b0d !important; }
    .pb-card { background: #13161a !important; border-color: #262a30 !important; }
    .pb-ink { color: #f3f0ea !important; }
    .pb-text { color: #c8c4bc !important; }
    .pb-muted { color: #8f949c !important; }
    .pb-line { border-top-color: #262a30 !important; }
    .pb-accent { background: #ff5a36 !important; }
    .pb-accent-text { color: #ff7c5e !important; }
    .pb-link { color: #ff7c5e !important; }
    .pb-btn { background: #ff5a36 !important; }
    .pb-btn a { color: #1d0a04 !important; }
  }
</style>
</head>
<body class="pb-bg" style="margin:0;padding:0;background:#f1ede4;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" class="pb-bg" style="background:#f1ede4;">
<tr>
<td align="center" style="padding:32px 16px;">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" class="pb-card" style="width:100%;max-width:600px;background:#fffdf8;border:1px solid #e2dcd0;border-radius:16px;">
<tr>
<td class="pb-sans" style="padding:38px 36px 34px 36px;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;">
${body}
</td>
</tr>
</table>
<table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin-top:16px;">
<tr>
<td class="pb-sans pb-muted" style="padding:0 10px;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;font-size:12px;line-height:1.65;color:#6b6f77;">
You are getting this email because [reason]. Written by [Name] in [City]. Reply to this email if you want to talk.
</td>
</tr>
</table>
</td>
</tr>
</table>
</body>
</html>`;
}

const paragraph = (text: string) =>
  `<p class="pb-sans pb-text" style="margin:0 0 16px 0;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.68;color:#34383f;">${text}</p>`;

const signOff = (closing: string) => `<p class="pb-sans pb-text" style="margin:26px 0 2px 0;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;font-size:16px;line-height:1.6;color:#34383f;">${closing}</p>
<p class="pb-serif pb-ink" style="margin:0 0 2px 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-size:24px;line-height:1.2;color:#16181c;">[Name]</p>
<p class="pb-sans pb-muted" style="margin:0;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;font-size:13px;line-height:1.6;color:#6b6f77;">[Your city]</p>`;

const firstEmailHtml = emailShell(
  "Hello from [Name]",
  `<p class="pb-mono pb-accent-text" style="margin:0 0 18px 0;font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#c8421c;">Hello</p>
<h1 class="pb-serif pb-ink" style="margin:0 0 18px 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:36px;line-height:1.12;letter-spacing:-0.01em;color:#16181c;">Hello [first name],</h1>
${paragraph("Thanks for signing up. I am [Name], and I make [one line about what you do].")}
${paragraph("I will write once in a while with [what people can expect]. No noise. If you reply to this email, it comes straight to me.")}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0 22px 0;">
<tr>
<td class="pb-btn" style="border-radius:999px;background:#c8421c;">
<a href="[https://your-link.example]" class="pb-sans" style="display:inline-block;padding:13px 24px;font-family:'Instrument Sans','Helvetica Neue',Arial,sans-serif;font-size:15px;font-weight:600;line-height:1;color:#fffaf5;text-decoration:none;border-radius:999px;">[link label]</a>
</td>
</tr>
</table>
${signOff("Talk soon,")}`,
);

const shortNoteHtml = emailShell(
  "A quick note",
  `<p class="pb-mono pb-accent-text" style="margin:0 0 18px 0;font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#c8421c;">A short note</p>
<h1 class="pb-serif pb-ink" style="margin:0 0 18px 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:34px;line-height:1.12;letter-spacing:-0.01em;color:#16181c;">Hi [first name],</h1>
${paragraph("[one or two sentences about why you are writing. Keep it to what you would say out loud.]")}
${paragraph("[the one thing you want them to do or know.]")}
${paragraph('If it helps, here is the link: <a class="pb-link" href="[https://your-link.example]" style="color:#c8421c;text-decoration:underline;">[optional link]</a>.')}
${signOff("Best,")}`,
);

const longerLetterHtml = emailShell(
  "A longer note from [Name]",
  `<p class="pb-mono pb-accent-text" style="margin:0 0 18px 0;font-family:'JetBrains Mono',ui-monospace,Menlo,monospace;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#c8421c;">A letter</p>
<h1 class="pb-serif pb-ink" style="margin:0 0 18px 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:36px;line-height:1.12;letter-spacing:-0.01em;color:#16181c;">Hi [first name],</h1>
${paragraph("I want to tell you about [what changed or what you have been working on].")}
${paragraph("[Write two or three short paragraphs here. What happened, why it matters, and what you are still unsure about.]")}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:24px 0;">
<tr><td class="pb-line" style="border-top:1px solid #e2dcd0;font-size:1px;line-height:1px;">&nbsp;</td></tr>
</table>
<p class="pb-serif pb-ink" style="margin:0 0 20px 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-size:24px;line-height:1.35;color:#16181c;">[the detail that matters most. One honest example is enough.]</p>
${paragraph("Next, [what comes next].")}
${paragraph("[how people can reply or get involved. A real person reads every reply.]")}
${signOff("Warmly,")}
<p class="pb-serif pb-muted" style="margin:24px 0 0 0;font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-style:italic;font-size:16px;line-height:1.5;color:#6b6f77;">P.S. [one more small thing worth knowing.]</p>`,
);

export const EMAIL_TEMPLATES: EmailTemplate[] = [
  {
    id: "first-email",
    name: "First email",
    summary: "A warm hello for a new sign up or a first message to a customer.",
    subject: "Hello from [Name]",
    purpose:
      "Use this after someone signs up, joins your list or becomes a customer. It says who you are, what they will get from you and how to reach you.",
    change: [
      "[first name] with the reader's name",
      "[Name], [Your city] and [reason] with your own details",
      "[one line about what you do] and [what people can expect] with your own words",
      "[link label] and [https://your-link.example] with the one page you want them to open",
    ],
    send: "Call send_email with this HTML in html and the plain text version in body. Use a new idempotency_key for each recipient.",
    html: firstEmailHtml,
    text: `Hi [first name],

Thanks for signing up. I am [Name], and I make [one line about what you do].

I will write once in a while with [what people can expect]. No noise. If you reply to this email, it comes straight to me.

[link label]: [https://your-link.example]

Talk soon,
[Name]
[Your city]`,
  },
  {
    id: "short-note",
    name: "Short note",
    summary: "Two or three lines for a thank you, a follow up or a small update.",
    subject: "A quick note",
    purpose:
      "Use this for one person when a full letter is too much: a thank you, a follow up, or a short update with one link.",
    change: [
      "[first name], [Name] and [Your city]",
      "[one or two sentences about why you are writing] with your own news",
      "[the one thing you want them to do or know]",
      "[optional link] and [https://your-link.example] with a real address, or delete that line",
    ],
    send: "Call send_email with this HTML in html and the plain text version in body. The note has no button on purpose. A normal reply is enough.",
    html: shortNoteHtml,
    text: `Hi [first name],

[one or two sentences about why you are writing. Keep it to what you would say out loud.]

[the one thing you want them to do or know.]

If it helps, here is the link: [optional link] [https://your-link.example]

Best,
[Name]
[Your city]`,
  },
  {
    id: "longer-letter",
    name: "Longer letter",
    summary: "A calm letter for an update, a launch or one idea told properly.",
    subject: "A longer note from [Name]",
    purpose:
      "Use this when a short note is not enough: a project update, a launch note, or one thing you want to explain calmly with an example.",
    change: [
      "[first name], [Name] and [Your city]",
      "[what changed or what you have been working on] with your own story",
      "the middle paragraphs with something real from your work",
      "[the detail that matters most] with one honest example",
      "[what comes next] with a real date or a clear next step",
      "[how people can reply or get involved] and [one more small thing worth knowing]",
    ],
    send: "Call send_email with this HTML in html and the plain text version in body. Both versions are the same letter, so edit both together.",
    html: longerLetterHtml,
    text: `Hi [first name],

I want to tell you about [what changed or what you have been working on].

[Write two or three short paragraphs here. What happened, why it matters, and what you are still unsure about.]

[the detail that matters most. One honest example is enough.]

Next, [what comes next].

[how people can reply or get involved. A real person reads every reply.]

Warmly,
[Name]
[Your city]

P.S. [one more small thing worth knowing.]`,
  },
  {
    id: "plain-text",
    name: "Plain text",
    summary: "Just words, no formatting. Looks like a normal email from a person.",
    subject: "A short update",
    purpose:
      "Use this for a quick personal update, a reply style message, or any time HTML would feel like too much. It arrives as plain text only.",
    change: [
      "[first name], [Name] and [Your city]",
      "[one or two sentences about why you are writing]",
      "[the one thing you want them to know or do]",
      "Delete any line you do not need",
    ],
    send: "Call send_email with this text in body and leave html out. Postbox sends it as plain text and stores it with the outbox.",
    html: null,
    text: `Hi [first name],

[one or two sentences about why you are writing.]

[the one thing you want them to know or do.]

Thanks,
[Name]
[Your city]`,
  },
];

export function getTemplate(id: string): EmailTemplate | undefined {
  return EMAIL_TEMPLATES.find((template) => template.id === id);
}
