# Recursion Tree Visualizer

An interactive recursion tree visualizer for arbitrary C++ code. Paste any C++ recursive function, LeetCode `class Solution`, template, or full program with `main()` and global memo tables. A Netlify Function uses an LLM to translate the C++ into standalone JavaScript and explain its complexity, while a sandboxed Web Worker actually executes the translated code to record every call and return event and animate the real recursion tree.

## Project Structure

- `index.html` — Single-file frontend (plain HTML, CSS, vanilla JS, Blob Web Worker, SVG tree renderer, and step-by-step animation controls).
- `netlify.toml` — Netlify configuration (`publish = "."`, `functions = "netlify/functions"`).
- `netlify/functions/analyze.js` — Serverless endpoint (`POST /.netlify/functions/analyze`) that validates input, calls Gemini (or Anthropic fallback), and returns `{ text }`.

## Deploy to Netlify

> **Important:** Do **not** use Netlify's manual drag-and-drop site deploy. Drag-and-drop deploys only upload static files and do **not** deploy `netlify/functions`.

1. **Push to GitHub**
   Create a new GitHub repository and push all files in this directory (`index.html`, `netlify.toml`, `netlify/functions/analyze.js`, `README.md`).

2. **Import into Netlify**
   - Log in to [Netlify](https://app.netlify.com/) and click **Add new site** -> **Import an existing project**.
   - Connect your GitHub account and select your repository.
   - Leave the build command empty (no build step is needed) and confirm the publish directory is `.` and functions directory is `netlify/functions` (loaded automatically from `netlify.toml`).
   - Click **Deploy site**.

3. **Set `GEMINI_API_KEY` in Environment variables**
   - In your Netlify site dashboard, go to **Site configuration** -> **Environment variables**.
   - Click **Add a variable** and set:
     - Key: `GEMINI_API_KEY`
     - Value: your Google Gemini API key
   - *(Optional)* You can also set `GEMINI_MODEL` (defaults to `gemini-2.5-flash`), or set `ANTHROPIC_API_KEY` instead if you want to use Anthropic when `GEMINI_API_KEY` is absent.

4. **Redeploy**
   - Go to the **Deploys** tab and click **Trigger deploy** -> **Deploy site** so the serverless function picks up the new environment variable.

## Local Development

Install the Netlify CLI if you want to test functions locally:

```bash
npm install -g netlify-cli
GEMINI_API_KEY=your_key_here netlify dev
```
