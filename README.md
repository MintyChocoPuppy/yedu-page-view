# Yedu · Page View for ChatGPT on the web

Yedu (页读) is an independent reading prototype for long study conversations. It gives each passage a place on a page. A student can go back to a familiar diagram, try a question and return to the page they were reading.

**Start here.** [Download the self-contained demo](downloads/Yedu-Offline-Demo-0.6.2.zip), unzip it and open `Yedu-Demo.html` in a recent version of Chrome. It uses a sample math lesson and requires no account. The demo illustrates reading and navigation. Testing ChatGPT's own controls and branching requires a supported conversation on the website. The original interface and sample lesson are in Chinese.

| Package | What it contains | Source |
| --- | --- | --- |
| [Chrome 0.6.2](downloads/Yedu-Chrome-0.6.2.zip) | Current unpacked Manifest V3 extension | [chrome](chrome/) |
| [Safari userscript 0.6.1](downloads/Yedu-Safari-Userscript-0.6.1.zip) | Archived iPhone Safari trial for a compatible userscript manager | [safari](safari/) |
| [Safari Web Extension 0.6.1](downloads/Yedu-Safari-WebExtension-0.6.1.zip) | Unsigned source package for Apple packaging and signing | [safari](safari/) |

[Package checksums](downloads/SHA256SUMS.txt) · [13 recovered versions](HISTORY.md) · [Build and test](#build-and-test) · [Privacy and limits](#privacy-and-limits)

## How a study session works

1. **Read across pages.** Headings, paragraph boundaries and the available space guide pagination. A long answer can grow while earlier pages remain available. A wider window can show several pages side by side.
2. **Find a visual landmark.** Click the book title to open the contents or the page number to see thumbnails. In Chrome 0.6.2, hold the round button in the bottom bar to preview pages. Use the arrow keys or drag with the right mouse button to move through a book.
3. **Use the original control.** A reading page contains a passive rendering of the material. Opening a supported interactive block brings the original web element above the book. Its own event handlers handle the interaction. Close the overlay to resume reading.
4. **Ask in the margin.** The pencil on a page starts a follow-up. If the website offers branching, Yedu can open the site's branch flow, associate that separate chat with a note and keep it out of the main page sequence. The bottom composer continues the main conversation.
5. **Return later.** The reader keeps separate local positions for the main text and linked notes. It can restore the reading location when it can identify the content again.

| Label in the prototype | Meaning |
| --- | --- |
| 页读 | Open Yedu |
| 目录 | Contents |
| 追问 | Ask about this page |
| 继续正文 | Continue the main conversation |
| 展开互动 | Open the original interactive control |
| 收起便条 | Close the note |

## Try the browser builds

**Chrome.** Extract the Chrome ZIP. Open `chrome://extensions`, enable Developer mode and select **Load unpacked**. Pick the directory containing `manifest.json`. Open a saved conversation at `https://chatgpt.com/` and use the extension button or `Alt+Shift+B` if available. The extension requests temporary access to the active tab on invocation. You can separately allow automatic connection to new ChatGPT branch tabs. Without that permission, activate Yedu manually on a new branch tab.

**iPhone Safari.** Extract the userscript ZIP. Put `Folio.user.js` in the script directory selected by a compatible manager such as [Userscripts](https://github.com/quoid/userscripts). Enable the manager for `chatgpt.com`, open its panel once, verify that the script is enabled, and reload the saved conversation in Safari. Tap 页读. Use one installation method at a time. [Original iPhone instructions in Chinese](safari/iphone.md).

The archived Web Extension ZIP is for building a signed Safari extension. It cannot be installed as an iPhone app by opening the ZIP. Both mobile packages target Safari. This project has no integration with the official ChatGPT iPhone app.

## Build and test

The two directories preserve separate release trees. Run these PowerShell commands from the repository root. The verification environment used Node.js 24 and npm 11. Safari packaging also calls Python 3 via `python`. Each folder has its own lockfile. The browser downloads may take a few minutes.

```powershell
$env:FOLIO_STAGE = '1'
Set-Location .\chrome
npm.cmd ci
node node_modules/playwright/cli.js install chromium
npm.cmd run typecheck
npm.cmd test
Set-Location ..\safari
npm.cmd ci
node node_modules/playwright/cli.js install chromium webkit
npm.cmd run typecheck
npm.cmd test
Set-Location ..
```

Each test command builds the reader first. For a build alone, run `npm.cmd run build` inside the chosen folder. Keep `FOLIO_STAGE=1` to separate the two output trees. Read the Chrome build in `chrome/stage/页读-Chrome` and the Safari packages in `safari/stage/页读-iPhone-Safari`. The older Safari tree also produces its contemporary Chrome bundle. The current Chrome release comes from `chrome/`.

For the optional cross-version pagination check, build Safari first, set `FOLIO_PREVIOUS_BUNDLE` to the absolute path of `safari/stage/页读-Chrome/reader.js`, then run the Chrome tests. The tests use synthetic lessons and temporary profiles. Their results cannot establish compatibility with every live ChatGPT page, browser or iPhone.

## Privacy and limits

- The extension reads content already available to the browser. It does not require an API key, a separate server or a transcript upload. Opening a conversation, requesting images, creating a branch or sending a message can involve the website and its normal network requests. A branch can appear in ChatGPT history.
- The reader can store excerpts, selected text, titles, conversation paths, note questions and answers, formatting and reading positions locally. Chrome uses extension storage backed by IndexedDB. The userscript uses its manager's storage. These stores do not sync with each other. Protect the browser profile and save important notes before clearing data or replacing an installation.
- Unlinking a local note leaves the website's chat intact. Opening a branch requires the corresponding account and access to that conversation. The prototype relies on the website's visible controls. The website may change its layout, labels, availability or behavior.
- In very long conversations, earlier turns can disappear from the loaded page. The reader can use available previews and request missing portions as you navigate. An unloaded interactive element may need to be restored by the website first. The reader does not keep a complete offline copy of every chat.
- The original project notes in [Chrome](chrome/README.md) and [Safari](safari/README.md) use the earlier working-directory name `work`. On the main branch use the relevant platform directory. Tagged archives keep the original paths.

## Project status and attribution

This is a personal prototype shared for review. Yedu is independent of OpenAI. ChatGPT and the OpenAI Blossom belong to OpenAI. The Chrome build uses the [official Blossom artwork](https://openai.com/brand/) to identify the ChatGPT composer. The book icon identifies Yedu. No software license has been added to these recovered sources. Third-party names, artwork and dependencies remain subject to their respective terms.
