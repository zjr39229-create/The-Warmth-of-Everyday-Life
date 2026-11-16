import "./style.css";
import { startApplication } from "./app/Application";

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("Missing application root");
const dispose = startApplication(root);
if (import.meta.hot) import.meta.hot.dispose(dispose);
