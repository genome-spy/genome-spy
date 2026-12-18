const css = `
@scope {
:scope {
--genome-spy-basic-spacing: 10px;
--genome-spy-font-family:
system-ui, "Segoe UI", Roboto, Helvetica, Arial, sans-serif,
"Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol";

font-family: var(--genome-spy-font-family);

position: relative;

display: flex;
flex-direction: column;
}

/* Public color properties remain unset so host overrides can inherit. */
.gs-theme-colors {
position: absolute;
width: 0;
height: 0;
overflow: hidden;
visibility: hidden;
pointer-events: none;
--_genome-spy-foreground: light-dark(black, #e5ebf1);
--_genome-spy-stroke: light-dark(gray, #a0adba);
--_genome-spy-grid: light-dark(lightgray, #3a4653);
--_genome-spy-chromosome-tick: light-dark(#989898, #b0bdca);
--_genome-spy-symbol-stroke: light-dark(#888, #c0cbd6);
--_genome-spy-background: transparent;
}

.canvas-wrapper {
position: relative;
flex-grow: 1;
overflow: hidden;
}

canvas {
display: block;
touch-action: none;
transform: scale(1, 1);
opacity: 1;

@media (prefers-reduced-motion: no-preference) {
transition:
transform 0.6s,
opacity 0.6s;
}

&:focus,
&:focus-visible {
outline: none;
}
}

.loading {
> canvas {
transform: scale(0.95, 0.95);
opacity: 0;
}
}

.loading-indicators {
position: absolute;
inset: 0;

user-select: none;
pointer-events: none;

> div {
container-type: size;
}

div {
position: absolute;
display: flex;
align-items: center;
justify-content: center;

> div {
font-size: 11px;
transition: opacity 0.2s;
background: white;
padding: 2px 5px;
display: flex;
border-radius: 3px;
gap: 0.5em;
opacity: 0;

&.loading {
opacity: 0.5;
transition-delay: 100ms;

@starting-style {
opacity: 0;
}
}

&.error {
opacity: 0.8;
color: firebrick;
white-space: pre-line;
overflow-wrap: anywhere;
}

&:not(.error) {
white-space: nowrap;

@container (width < 120px) and (height >= 120px) {
rotate: -90deg;
}

@container (width < 120px) and (height < 120px) {
padding: 2px;

> span {
display: none;
}
}
}

> * {
display: block;
}

.percentage {
display: inline-block;
inline-size: 2ch;
text-align: end;
white-space: nowrap;
font-variant-numeric: tabular-nums;
}

img {
width: 1.5em;
height: 1.5em;
}
}
}
}

.gs-tooltip {
position: fixed;
inset: auto;
margin: 0;
border: 0;

max-width: 450px;
overflow: hidden;

--background-color: light-dark(#f6f6f6, #252f3b);
background: var(--background-color);
color: var(--genome-spy-foreground, light-dark(black, #e5ebf1));
padding: var(--genome-spy-basic-spacing);

--font-size: 12px;
font-size: var(--font-size);

box-shadow: 0px 3px 15px 0px rgba(0, 0, 0, 0.21);

&:not(.sticky) {
pointer-events: none;
}

transition:
outline-color 0.3s ease-in-out,
box-shadow 0.3s ease-in-out;

outline: 0px solid transparent;
&.sticky {
outline: 2px solid currentColor;
box-shadow: 0px 3px 18px 0px rgba(0, 0, 0, 0.3);
}

z-index: 100;

> :last-child {
margin-bottom: 0;
}

> .title {
padding-bottom: calc(var(--genome-spy-basic-spacing) / 2);
margin-bottom: calc(var(--genome-spy-basic-spacing) / 2);
border-bottom: 1px dashed var(--background-color);
border-bottom: 1px dashed
color-mix(in srgb, currentColor 25%, var(--background-color));
}

.summary {
font-size: 12px;
}

table {
width: auto;
max-width: none;
margin: 0;
background: transparent;
border-collapse: collapse;
font-size: var(--font-size);

th,
td {
border: 0;
background: transparent;
color: inherit;
padding: 2px 0.4em;
vertical-align: top;
font-size: var(--font-size);

&:first-child {
padding-left: 0;
}
}

th {
text-align: left;
font-weight: bold;
}
}

.color-legend {
display: inline-block;
width: 0.8em;
height: 0.8em;
margin-left: 0.4em;
box-shadow: 0px 0px 3px 1px var(--background-color);
}

.color-legend-unmapped {
background-color: transparent;
border: 1px solid currentColor;
box-sizing: border-box;
box-shadow: none;
}

.attributes {
.hovered {
background-color: light-dark(#e0e0e0, #3a4653);
}
}

.autoscroll-container {
max-height: min(40em, 50vh);
overflow-x: hidden;
overflow-y: auto;
padding-right: var(--genome-spy-basic-spacing);
margin-right: calc(-1 * var(--genome-spy-basic-spacing));
}

.na {
color: light-dark(#aaa, #a0adba);
font-style: italic;
font-size: 80%;
}
}

.gene-track-tooltip {
.summary {
font-size: 90%;
}
}

.gs-input-binding {
display: grid;
grid-template-columns: max-content max-content;
column-gap: 1em;
row-gap: 0.3em;
justify-items: start;

> select,
> input:not([type="checkbox"]) {
width: 100%;
}

input[type="range"] + span {
display: inline-block;
margin-left: 0.3em;
min-width: 2.2em;
font-variant-numeric: tabular-nums;
}

input[type="range"],
input[type="radio"] {
vertical-align: text-bottom;
}

.radio-group {
display: flex;
align-items: center;
}

.description {
max-width: 26em;
grid-column: 1 / -1;
color: #777;
font-size: 90%;
margin-top: -0.5em;
}
}

.gs-input-bindings {
flex-basis: content;
font-size: 14px;
padding: var(--genome-spy-basic-spacing);
}

/* Body embeds must retain viewport bounds after failed startup cleanup. */
:scope:is(body) > .message-box {
position: fixed;
}

.message-box {
display: flex;
align-items: center;
justify-content: center;
position: absolute;
top: 0;
height: 100%;
width: 100%;

> div {
border: 1px solid red;
padding: 10px;
background: #fff0f0;
white-space: pre-wrap;
overflow-wrap: anywhere;
max-width: calc(100% - 40px);
max-height: calc(100% - 40px);
overflow: auto;
}
}
}
`;
export default css;
