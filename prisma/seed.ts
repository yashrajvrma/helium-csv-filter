import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

const SEED_COUNT = 10;

const NAMES = [
  "Arvind Rao",
  "Sajjan Kumar",
  "Dinesh Jogi",
  "Priya Nair",
  "Rohit Meena",
  "Asha Verma",
  "Balkrishna Pandey",
  "Nitin Sharma",
  "Farah Qureshi",
  "Sameer Makhecha",
  "Kavita Iyer",
  "Harpreet Singh",
];

const PLACES = [
  { city: "Mumbai", state: "Maharashtra", zone: "West", pincode: "400063" },
  { city: "Thane", state: "Maharashtra", zone: "West", pincode: "400706" },
  { city: "Jaipur", state: "Rajasthan", zone: "North", pincode: "302012" },
  { city: "Delhi", state: "Delhi", zone: "North", pincode: "110045" },
  { city: "Bengaluru", state: "Karnataka", zone: "South", pincode: "560037" },
  { city: "Hyderabad", state: "Telangana", zone: "South", pincode: "500081" },
  { city: "Pune", state: "Maharashtra", zone: "West", pincode: "411045" },
  { city: "Kolkata", state: "West Bengal", zone: "East", pincode: "700091" },
];

const STREETS = [
  "Sai Aura CHS, Plot 33",
  "Chitrakoot Colony, Kalwar Road",
  "Akshat Meadows, Villa 35",
  "Amber Tower G, Sector 40",
  "Green Vista Apartments, Block C",
  "Lake View Residency, Flat 1406",
];

const STATUSES = [
  "Installation Done",
  "Installation Done",
  "Installation Done",
  "Pending",
  "Rescheduled by Customer",
  "Self Installation",
];

const TECHNICIANS = ["Karimullah", "Hidayat", "Ramesh Yadav", "Suresh Patil"];
const PARTNERS = ["Anup Ji", "Cool Care Services", "Airtech Solutions"];
const SOURCES = ["D2C", "Amazon", "Dealer", "Flipkart"];
const BATCHES = ["Batch-1-Apr", "Batch-2-May", "Batch-3-Jun"];

function pick<T>(list: T[]): T {
  return list[Math.floor(Math.random() * list.length)];
}

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomMobile(): string {
  return String(randomInt(6, 9)) + String(randomInt(100000000, 999999999));
}

/** A date within the last `days` days, at UTC midnight. */
function randomDate(days: number): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - randomInt(0, days));
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function buildRow(index: number) {
  const place = pick(PLACES);
  const name = pick(NAMES);
  const status = pick(STATUSES);
  const installed = status === "Installation Done";

  const deliveryDate = randomDate(120);
  const serial = String(index + 1).padStart(4, "0");

  return {
    kitNo: "HSEED26" + serial,
    orderNo: "HEL/2627/" + randomInt(100000, 999999),
    customerName: name,
    mobile: randomMobile(),
    email:
      name.toLowerCase().replace(/[^a-z]/g, ".") + randomInt(1, 99) + "@example.com",
    address: pick(STREETS) + ", " + place.city,
    city: place.city,
    state: place.state,
    pincode: place.pincode,
    zone: place.zone,
    acUnits: randomInt(1, 3),
    deliveryDate,
    batch: pick(BATCHES),
    source: pick(SOURCES),
    status,
    installDate: installed ? addDays(deliveryDate, randomInt(1, 10)) : null,
    technicianName: installed ? pick(TECHNICIANS) : null,
    servicePartner: pick(PARTNERS),
    indoorSerialNo: installed ? "IDU" + randomInt(100000, 999999) : null,
    outdoorSerialNo: installed ? "ODU" + randomInt(100000, 999999) : null,
    photosUrl: installed
      ? "https://drive.google.com/drive/folders/seed" + serial
      : null,
    remarks: installed ? "Completed without issues" : "Awaiting customer slot",
    billingStatus: installed ? "Closed" : "Open",
    sourceSheet: "seed",
  };
}

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
  });

  const rows = Array.from({ length: SEED_COUNT }, (_, i) => buildRow(i));

  // Re-running the seed replaces the previous seed rows rather than stacking
  // more on top. Real uploads are left alone.
  await prisma.installation.deleteMany({ where: { sourceSheet: "seed" } });
  const { count } = await prisma.installation.createMany({
    data: rows,
    skipDuplicates: true,
  });

  console.log("Seeded " + count + " installations.");
  for (const row of rows) {
    console.log("  " + row.kitNo + "  " + row.customerName + "  " + row.city);
  }

  await prisma.$disconnect();
}

main();
