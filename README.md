# doodle-pdf

A cozy, 100% client-side Minecraft-themed PDF toolkit. No uploads, no servers, no accounts ? your files stay in your browser.

**Live:** https://alihassnainxdot.github.io/doodle-pdff/

## Tools (62 total ? all working, 100% local)

### Core 6 (hotbar 1?6)
| Tool | What it does | Output |
|---|---|---|
| **Merge PDFs** | Combine 2+ PDFs in chosen order. | PDF |
| **Split PDF** | Extract a page range or split every page. | PDF / ZIP |
| **Images to PDF** | Build a PDF from PNG/JPG/WEBP images. | PDF |
| **PDF to Images** | Render each page as a PNG/JPG at chosen quality/scale. | PNG/JPG/ZIP |
| **Rotate Pages** | Rotate all or selected pages by 90/180/270. | PDF |
| **PDF to Text** | Extract selectable text per page (reports scanned/image-only pages honestly). | TXT |

### More Features (+56 tools)
Open with the **More Features** button (or the banner under the grid). Tools are grouped by category and run in the same modal with real downloads.

- **Organize (11):** Extract Pages, Delete Pages, Reverse Pages, Interleave PDFs, Booklet Maker, N-up Sheet Grid, Uniform Page Size, Crop Margins, Add Page Margins, Duplicate Pages, Insert Blank Pages.
- **Convert (10):** PDF to PNG, PDF to JPG, PDF to WebP, PDF to Text (.txt), Markdown to PDF, Text to PDF, CSV Table to PDF, Convert & Resize Images, PDF to Tall Strip, Contact Sheet PDF.
- **Edit & Annotate (10):** Text Watermark, Logo Watermark, Page Numbers, Header & Footer, Bates Numbering, Rubber Stamp, Draw on PDF, Redact Keywords, Overlay PDF, Visual PDF Diff.
- **Forms & Meta (9):** Edit Metadata, Strip Metadata, Inspect PDF (report + .txt), Flatten Forms, Fill Form Fields, Add Form Fields, Extract Attachments, Attach Files to PDF, Remove Restrictions.
- **Paper Craft (8):** Lined Paper, Graph Paper, Dot Grid Paper, Music Staff Paper, Isometric Paper, Calendar Maker, Planner / To-Do, Label Sheet PDF.
- **Puzzle & Fun (8):** Word Search, Sudoku PDF, Maze PDF, Bingo Cards, Flashcards PDF, Certificate Maker, Pixel Art Mosaic (uses local block textures), Math Worksheet.

**Honest notes:** rasterizing tools (image export, drawn stamps/watermarks, redact, visual diff, mosaic) produce visual output that is not selectable/searchable where pages are flattened. Remove Restrictions unlocks RC4 owner/permission PDFs that open without a password; it does not crack open-passwords or AES encryption. PDF-to-Text depends on selectable text in the source.

## Controls
- **Mouse/touch:** click a card, drop/select files, adjust options, Run.
- **Keyboard:** `1`?`6` open core tools, `7` Golden Apple (+15 XP), `8` TNT (+5 XP + shake/particles), `9` Emerald (+10 XP), `Esc` closes modals, `/` focuses chest search when chest is open.
- **More Features:** header button or banner opens Creative Inventory (search + category tabs). A chest card opens the normal tool modal with a Back to Features button.

## Run locally
```bash
# from the repo root
python -m http.server 8000
# open http://localhost:8000
```

## Privacy / offline
- All processing happens in your browser (JavaScript + local vendored libs).
- No file uploads, no analytics, no external runtime requests (fonts/libs/assets are local).
- PDF.js worker is loaded from the same origin (`vendor/pdf.worker.min.js`).

## Credits
- **pdf-lib** (MIT) ? PDF creation/editing. Vendored in `vendor/pdf-lib.min.js`.
- **PDF.js** (Apache-2.0) ? PDF rendering/text extraction. Vendored in `vendor/pdf.min.js` and `vendor/pdf.worker.min.js`.
- **Minecraft-inspired UI** ? original CSS/DOM (no Mojang textures/audio). This is a fan-made tribute; not affiliated with or endorsed by Mojang/Microsoft. Minecraft is a trademark of Mojang Synergies AB.
- **Font:** Silkscreen (OFL) by Jason Kottke, vendored locally.

## AI disclosure
Built with AI assistance (coding agent) for Hack Club PHANTOM (#10609). The implementation, tool behavior, and limitations are reviewed and documented honestly.

## License
Project code is released under the MIT license (see `LICENSE` if present). Third-party assets/libs retain their own licenses.
