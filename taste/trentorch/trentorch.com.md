# TrenTorch design study

[Reference](https://trentorch.com/) · [Editable examples](index.html) · [Measured values](trentorch.com.json) · [Almanac](../../site/index.html)

## Design map

At 1440 × 900, the page places the headline and a technical illustration side by side. A 1360 px frame with 48 px of padding on either side leaves 1264 px for content. On phones, the figure follows the actions and the outer margin narrows to 20 px.

The background is warm white `#fcfcfa`. Headings use `#171820`, paragraphs use `#4a4b55`, and thin rules use `#e8e8e3`. Dark red `#ae1717` marks a word. Bright red `#d11f1f` traces movement. A 12 px corner softens a diagram, while a pill shape marks the main action.

| Role | Family | Size / line height in px | Weight | Tracking |
| --- | --- | --- | --- | --- |
| hero | Instrument Sans | 73.44 / 70.5 | 600 | -0.042em |
| section | Instrument Sans | 53.28 / 53.28 | 600 | -0.034em |
| heading | Instrument Sans | 22 / 23.76 | 600 | -0.025em |
| lead | Instrument Sans | 19.44 / 29.16 | 400 | 0em |
| body | Instrument Sans | 16 / 25.6 | 400 | 0em |
| label | Geist Mono | 11.5 / 14.95 | 500 | 0.1em |

Instrument Serif supplies editorial accents. Caveat appears in handwritten annotations. The editable study includes both faces.

## Taste DNA

### One changing word

Keep the line breaks stable. Use red for the word that changes. Readers can follow each variation without rereading the sentence.

### Follow the active path

Draw the full network in fine neutral strokes. Highlight a single route in red. The eye can trace the selected route while seeing its context.

### Two reading speeds

Use tightly spaced sans headings, relaxed body copy and small uppercase mono labels. Labels make sections easy to scan. The wider leading helps people read the details.

### Motion follows intent

Give the whole figure a slow entrance and respond quickly to a change in selection. The first view has time to settle. A selection still feels immediate.

The figure enters from 12 px below its resting position over 850 ms. A path changes over 300 ms, and a link changes color over 180 ms. The fast start and gentle finish of `cubic-bezier(.16,1,.3,1)` make the path easy to follow.

## Applying it to Almanac

The globe shows how six services connect to one desktop app. Pick an icon to read what the service contributes. Drag to turn the globe. The red italic word cycles through four ways to describe the workspace while the download action stays still.

The product tour uses fictional records. Each selection changes the example in the same window. Reduced motion starts the globe, wave and headline at rest. The pause control is available independently of the operating system setting.

The reference screenshot stays local and is excluded from the site build. When the capture is absent, the first study panel points to these notes.
