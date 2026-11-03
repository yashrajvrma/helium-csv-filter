import fs from "node:fs";
import path from "node:path";
import { COLUMNS } from "../src/lib/columns";

const header = COLUMNS.map((c) => c.label).join(",");
const example = [
  "HASI2605000001",
  "HEL/2627/0631678",
  "Arvind Rao",
  "9820377653",
  "arvind@example.com",
  '"A1 Vishal, Gen A K Vaidya Marg"',
  "Mumbai",
  "Maharashtra",
  "400063",
  "West",
  "1",
  "14-05-2026",
  "Batch-2-May",
  "D2C",
  "Installation Done",
  "16-05-2026",
  "20-05-2026",
  "Karimullah",
  "Anup Ji",
  "IDU123456",
  "ODU123456",
  "https://drive.google.com/drive/folders/xxxx",
  "Completed on time",
  "Open",
].join(",");

const out = path.join("docs", "installation-sheet-template.csv");
fs.writeFileSync(out, header + "\n" + example + "\n", "utf8");
console.log("Wrote " + out);
console.log(COLUMNS.length + " columns");
