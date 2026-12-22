# TASK.md: Take-home test: One Inbox

Deadline: submit by Thursday, 24 December 2026, as a reply to Muhammad Aamir's email.
Contact for questions: muhammad.aamir@etihadtown.com.pk

You are welcome to use AI tools.

## Background
Our staff, dealers and residents send us information every day as WhatsApp messages (English and Roman Urdu), voice notes, photos of receipts and deposit slips, bank SMS and emails. Someone in the office reads each one and types it into the system by hand. We would like one inbox that does this: it reads each message, sends it to the right department as a proper record, and lets staff check and confirm it.

## Departments
Sales | Finance | Recovery | Customer Service and Complaints | Marketing and Leads | File Transfer and Possession

## Example messages
1. AoA sir. Plot A-118 5 marla book kar dein. Client: Usman Tariq 0321-4455667. Price 44 lac, token 3 lac cash. 3 saal ki installments. Rehmat Estate - Imran
2. Salam, plot A-133. Maine 5 Dec ko installment jama karwa di thi phir bhi late fee lagi hai. Aur gali ki street light 1 hafte se band hai.
3. B-117 owner Zubair Ahmed, 3 installments due. 25 Dec tak 1 lakh dene ka wada kiya hai, baqi January mein.
4. Hi, saw your ad for 5 marla plots. Budget around 40 lakh. Please call 0312-9988776. - Ahmed Raza
5. (Voice note) ...Unhein Block C mein... nahi nahi, Block D mein 10 marla chahiye, budget 75 se 80 lac.

## What to build
- An inbox that accepts text, voice notes and images, sends each message to the right department and turns it into a record.
- A simple, user-friendly frontend with a clean design, where staff can review each record, fix it and confirm it.
- Some sample data and sample messages of your own to show it working.

## Agent features
- The agent uses tools to look up plots, owners, dealers and dues before it creates a record.
- If something is missing or unclear, it asks a follow-up question instead of guessing.
- Nothing is saved until a staff member approves it.
- It is not fooled by instructions hidden inside a message.
- Its tools are also available as an MCP server.
- A small set of test messages with expected results, to measure how accurate it is.

## Technology
- Required: TypeScript, a Next.js frontend and PostgreSQL. NestJS is preferred for the backend (Go is also fine).
- AI: any model and agent framework you like (for example Claude Agent SDK, Vercel AI SDK, LangGraph or your own loop), using tool calling and validated structured outputs.
- Voice and images: any speech-to-text and OCR or vision model that can handle Urdu and Roman Urdu.
- Deployment: deploy it on any host you like so we can try it live, and include Docker Compose so we can also run it locally.

## What to send (within 3 days)
- A link to your GitHub repository (private is fine) with aamirorbit added as a collaborator, and a short README explaining how it works and how to run it.
- The live link to your deployed app, with a test login for each department if needed.
- A short video (up to 5 minutes) showing it working.