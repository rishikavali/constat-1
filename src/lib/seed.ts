import { initialAccountCategories } from "./operations-models";
import { Database, emptyDatabase } from "./models";
import { shiftDay, today } from "./format";
import { customMetricSnapshot, type CustomTrackingDefinition } from "./custom-tracking";
import { defaultMetricConfiguration } from "./default-tracking";
import { machineryUsageValues } from "./machinery-usage";
import { calculatedDieselAmount } from "./diesel-amount";
import { DEMO_EARTH_WORK_ID, DEMO_PROJECT_ID } from "./demo-sample";
import { siteTrackingWorkspace } from "./tracking-workspace";
import { WORK_QUANTITY, WORK_REMARKS, WORK_REMOVED } from "./work-sheet";
export function samplePhoto(kind: "meter" | "bill" = "meter") {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 360;
  const x = c.getContext("2d")!;
  x.fillStyle = "#e5e5e5";
  x.fillRect(0, 0, 640, 360);
  x.fillStyle = "#222";
  x.fillRect(75, 55, 490, 235);
  x.fillStyle = "#c7cbbf";
  x.fillRect(105, 105, 430, 120);
  x.fillStyle = "#222";
  x.font = "56px monospace";
  x.fillText("001245.0", 130, 185);
  x.fillStyle = "#fff";
  x.font = "18px sans-serif";
  x.fillText("HOUR METER · SAMPLE IMAGE", 110, 265);
  if (kind === "bill") {
    x.fillStyle = "#fff";
    x.fillRect(0, 0, 640, 360);
    x.fillStyle = "#222";
    x.font = "24px sans-serif";
    x.fillText("SAMPLE DIESEL RECEIPT", 65, 70);
    x.font = "20px monospace";
    x.fillText("Diesel: 80 L x INR 95", 65, 140);
    x.fillText("Total: INR 7,600", 65, 190);
    x.fillText("Illustration for local demo", 65, 280);
  }
  return c.toDataURL("image/jpeg", 0.7);
}
export function createSeed(photo: string, billPhoto: string = photo): Database {
  const db = emptyDatabase(),
    stamp = new Date().toISOString(),
    base = (id: string) => ({ id, createdAt: stamp, updatedAt: stamp }),
    projectId = DEMO_PROJECT_ID,
    sampleDay = today();
  db.companies = [{ ...base("company-demo"), name: "ABC Constructions" }];
  db.projects = [
    {
      ...base(projectId),
      companyId: "company-demo",
      nextAccountNumber: 3,
      name: "Residential Tower",
      siteName: "Block A · Hyderabad",
      location: "Hyderabad, Telangana",
      description: "A 12-storey residential development.",
      startDate: shiftDay(sampleDay, -120),
      status: "Active",
    },
  ];
  db.machines = [
    {
      ...base("machine-1"),
      projectId,
      name: "Excavator 01",
      type: "Excavator",
      identification: "TS 09 EX 2041",
      status: "Active",
    },
    {
      ...base("machine-2"),
      projectId,
      name: "Concrete Mixer 01",
      type: "Concrete Mixer",
      identification: "MX-001",
      status: "Active",
    },
    {
      ...base("machine-3"),
      projectId,
      name: "Tractor 01",
      type: "Tractor",
      identification: "TS 07 TR 1165",
      status: "Maintenance",
    },
  ];
  db.employees = [
    "Ravi Kumar",
    "Ananya Reddy",
    "Suresh Rao",
    "Priya Sharma",
    "Vijay Singh",
    "Arjun Patel",
  ].map((name, i) => ({
    ...base(`employee-${i}`),
    projectId,
    name,
    designation: [
      "Site Engineer",
      "Civil Engineer",
      "Supervisor",
      "Project Engineer",
      "Machine Operator",
      "Driver",
    ][i],
    code: `EMP-00${i + 1}`,
    status: "Active",
  }));
  for (let day = 6; day >= 0; day--) {
    const date = shiftDay(sampleDay, -day);
    db.labour.push({
      ...base(`labour-${day}`),
      projectId,
      date,
      count: [63, 58, 61, 55, 60, 57, 52][day],
      notes: "",
    });
    db.employees.forEach((e, i) =>
      db.attendance.push({
        ...base(`attendance-${day}-${i}`),
        projectId,
        employeeId: e.id,
        date,
        status: i < 4 + (day % 2) ? "Present" : "Absent",
        notes: "",
      }),
    );
    db.diesel.push({
      ...base(`diesel-${day}-1`),
      projectId,
      date,
      machineId: "machine-1",
      litres: 80 - day * 4,
      costPerLitre: 95,
      meterReading: 1245 - day * 8,
      photo,
      billPhoto,
      legacyMissingBill: false,
      notes: "Morning refuelling",
    });
    if (day % 2 === 0)
      db.diesel.push({
        ...base(`diesel-${day}-2`),
        projectId,
        date,
        machineId: "machine-2",
        litres: 32 + day,
        costPerLitre: 95,
        meterReading: 560 - day * 5,
        photo,
        billPhoto,
        legacyMissingBill: false,
        notes: "",
      });
  }
  (["Steel", "Cement", "Coarse Aggregate", "Fine Aggregate"] as const).forEach(
    (material, i) => {
      db.transactions.push({
        ...base(`material-${i}-received`),
        projectId,
        material,
        type: "Received",
        area: "",
        legacyAreaMissing: false,
        quantity: [42, 1000, 80, 65][i],
        date: shiftDay(sampleDay, -6),
        supplier: [
          "Deccan Steel",
          "UltraTech Distributor",
          "Sri Sai Aggregates",
          "Sri Sai Aggregates",
        ][i],
        reference: `CH-10${i}`,
        vehicle: "",
        notes: "",
      });
      db.transactions.push({
        ...base(`material-${i}-consumed`),
        projectId,
        material,
        type: "Consumed",
        area: material === "Steel" ? "Foundation" : "",
        legacyAreaMissing: false,
        quantity: [17, 430, 45, 20][i],
        date: sampleDay,
        supplier: "",
        reference: "",
        vehicle: "",
        notes: "Block A works",
      });
    },
  );
  db.storeItems = [
    {
      ...base("store-pump"),
      projectId,
      name: "Water Pump",
      category: "Pumps",
      specification: "3 HP",
      totalQuantity: 3,
      unit: "Nos",
      status: "Active",
      notes: "",
    },
    {
      ...base("store-vibrator"),
      projectId,
      name: "Vibrator",
      category: "Concrete equipment",
      specification: "",
      totalQuantity: 4,
      unit: "Nos",
      status: "Active",
      notes: "",
    },
  ];
  db.workActivities = [
    {
      ...base("activity-earthwork"),
      projectId,
      name: "Earthwork",
      defaultUnit: "m³",
      status: "Active",
    },
    {
      ...base("activity-blasting"),
      projectId,
      name: "Blasting",
      defaultUnit: "",
      status: "Active",
    },
  ];
  db.accountCategories = initialAccountCategories.map((name, i) => ({
    ...base(`category-${i}`),
    projectId,
    name,
    status: "Active",
  }));
  for (let day = 2; day >= 0; day--) {
    const date = shiftDay(sampleDay, -day);
    db.storeUsage.push({
      ...base(`usage-${day}`),
      projectId,
      storeItemId: "store-pump",
      date,
      used: "Yes",
      quantity: 2,
      team: "Site team",
      workArea: "Block A",
      notes: "",
    });
    db.workLogs.push({
      ...base(`work-${day}`),
      projectId,
      date,
      activityId: "activity-earthwork",
      location: "Block A",
      quantity: 250 - day * 40,
      unit: "m³",
      description: "Excavation for footing area",
      status: day === 0 ? "Completed" : "Ongoing",
      notes: "",
    });
    db.concrete.push({
      ...base(`concrete-${day}`),
      projectId,
      date,
      quantity: 30 - day * 5,
      area: day === 0 ? "Structural" : "Foundation",
      grade: "M25",
      pourLocation: "Footing F1–F8",
      notes: "",
    });
  }
  db.storeUsage.push({
    ...base("usage-vibrator"),
    projectId,
    storeItemId: "store-vibrator",
    date: sampleDay,
    used: "No",
    quantity: null,
    team: "",
    workArea: "",
    notes: "",
  });
  db.accounts = [
    {
      ...base("account-receipt"),
      projectId,
      entryNumber: "SITE-0001",
      date: shiftDay(sampleDay, -2),
      type: "Receipt",
      categoryId: "category-7",
      description: "Site cash advance",
      amount: 50000,
      paymentMode: "Bank Transfer",
      party: "Head office",
      reference: "ADV-001",
      photo: "",
      notes: "",
    },
    {
      ...base("account-expense"),
      projectId,
      entryNumber: "SITE-0002",
      date: sampleDay,
      type: "Expense",
      categoryId: "category-0",
      description: "Diesel purchase",
      amount: 7600,
      paymentMode: "Cash",
      party: "Local fuel station",
      reference: "BILL-01",
      photo: billPhoto,
      notes: "",
    },
  ];
  db.issues = [
    {
      ...base("issue-machine"),
      projectId,
      date: sampleDay,
      time: "09:15",
      type: "Machinery Breakdown",
      title: "Hydraulic pressure dropped",
      description: "Hydraulic pressure dropped during excavation.",
      severity: "High",
      status: "Open",
      machineId: "machine-1",
      storeItemId: "",
      location: "Block A",
      reportedBy: "Ravi Kumar",
      photo: "",
      resolutionNotes: "",
      resolvedDate: "",
    },
  ];
  return db;
}

export function createDemoSeed(photo: string, billPhoto: string = photo): Database {
  const db = createSeed(photo, billPhoto);
  const projectId = DEMO_PROJECT_ID;
  const sampleDay = db.labour.find(row => row.id === "labour-0")?.date ?? today();
  const base = (id: string, day = sampleDay) => {
    const stamp = `${day}T02:30:00.000Z`;
    return { id, createdAt: stamp, updatedAt: stamp };
  };
  const dayAgo = (days: number) => shiftDay(sampleDay, -days);
  // Use real record dates for the demo history while leaving the shared test seed unchanged.
  for (const rows of [db.labour, db.attendance, db.diesel, db.transactions, db.storeUsage, db.workLogs, db.concrete, db.accounts, db.issues]) {
    for (const row of rows) Object.assign(row, base(row.id, row.date));
  }
  for (const rows of [db.machines, db.employees, db.storeItems, db.workActivities, db.accountCategories]) {
    for (const row of rows) Object.assign(row, base(row.id, dayAgo(12)));
  }
  db.machines.forEach(machine => { machine.meterUnit = machine.id === "machine-3" ? "Kilometres" : "Hours"; });
  db.employees.forEach((employee, index) => { employee.employeeType = index < 4 ? "Technical" : "Non-Technical"; });

  const usageDefinition = defaultMetricConfiguration(db, projectId, "daily-machinery-usage");
  for (const fill of db.diesel) {
    const machine = db.machines.find(row => row.id === fill.machineId)!;
    fill.meterUnit = machine.meterUnit;
    fill.amount = calculatedDieselAmount(fill.litres, fill.costPerLitre);
    // Attach only the photos that illustrate this particular reading and receipt.
    if (fill.id !== "diesel-0-1") { fill.photo = ""; fill.billPhoto = ""; }
    if (fill.date === sampleDay && machine.id === "machine-1") continue;
    const worked = machine.id === "machine-1" ? 8 : 5;
    const unit = machine.meterUnit === "Kilometres" ? "Kilometres" : "Hours";
    db.defaultTrackingEntries.push({
      ...base(`demo-usage-${fill.id}`, fill.date), projectId, date: fill.date,
      metricId: "daily-machinery-usage", definition: usageDefinition,
      values: machineryUsageValues({
        machineId: machine.id, machineName: machine.name, status: "Used", method: "Meter readings",
        unit, configuredUnit: unit, opening: String(fill.meterReading - worked),
        closing: String(fill.meterReading), quantity: "", remarks: "",
      }, fill.date),
    });
  }
  const tractor = db.machines[2];
  const haulDay = dayAgo(2);
  db.defaultTrackingEntries.push({
    ...base("demo-tractor-usage", haulDay), projectId, date: haulDay,
    metricId: "daily-machinery-usage", definition: usageDefinition,
    values: machineryUsageValues({
      machineId: tractor.id, machineName: tractor.name, status: "Used", method: "Meter readings",
      unit: "Kilometres", configuredUnit: "Kilometres", opening: "2311", closing: "2349.5",
      quantity: "", remarks: "Aggregate deliveries from the supplier yard.",
    }, haulDay),
  });
  db.diesel.push({
    ...base("demo-tractor-diesel", haulDay), projectId, date: haulDay, machineId: tractor.id, meterUnit: "Kilometres",
    litres: 15, costPerLitre: 95, amount: 1425, meterReading: 2349.5,
    photo: "", billPhoto: "", legacyMissingBill: false, notes: "Refuelled after aggregate deliveries.",
  });
  const expenseExamples = [
    ["Transport for formwork panels", 2400, 1],
    ["Replacement pump hose and fittings", 680, 3],
    ["Gloves and safety goggles", 1750, 5],
  ] as const;
  expenseExamples.forEach(([description, amount, days], index) => {
    const date = dayAgo(days);
    db.accounts.push({
      ...base(`demo-expense-${index}`, date), projectId, date, type: "Expense", description, amount,
      entryNumber: `SITE-000${index + 3}`, categoryId: "", paymentMode: "Cash", party: "", reference: "", photo: "", notes: "",
    });
  });
  db.projects[0].nextAccountNumber = db.accounts.length + 1;
  db.issues[0].severity = "";
  db.issues[0].assignedTo = "user-demo-employee";
  db.issues[0].assignedToName = "Site Employee";
  db.issues[0].targetResolutionDate = shiftDay(sampleDay, 2);
  const repaired = dayAgo(1);
  db.issues.push({
    ...db.issues[0], ...base("demo-issue-resolved", dayAgo(4)), date: dayAgo(4), title: "Leaking pump hose",
    description: "The pump hose leaked at the coupling.", status: "Resolved", machineId: "", storeItemId: "store-pump",
    resolutionNotes: "Replaced the gasket and tested the pump.", resolvedDate: repaired,
    resolvedAt: `${repaired}T05:30:00.000Z`, resolvedBy: "user-demo-admin", resolvedByName: "ConStat Admin",
    updatedAt: `${repaired}T05:30:00.000Z`,
  });
  const earthWork: CustomTrackingDefinition = {
    ...base(DEMO_EARTH_WORK_ID), projectId, name: "Earth Work", description: "",
    status: "Active", dataType: "text", unit: "", showOnDashboard: false,
    parameters: [
      { id: WORK_QUANTITY, name: "Quantity executed", dataType: "number", unit: "m³", required: true, showOnDashboard: false },
      { id: WORK_REMARKS, name: "Remarks", dataType: "text", unit: "", required: false, showOnDashboard: false },
      { id: WORK_REMOVED, name: "Removed", dataType: "yes_no", unit: "", required: false, showOnDashboard: false },
    ],
  };
  db.customTrackingDefinitions.push(earthWork);
  db.workItemRateEvents.push({ id: "demo-earth-work-rate", projectId, definitionId: earthWork.id,
    unit: "m³", rate: 285, effectiveAt: `${dayAgo(4)}T00:00:00.000Z` });
  db.trackingWorkspaces.push({
    ...siteTrackingWorkspace(db, projectId),
    customItems: [{ definitionId: earthWork.id, group: "Daily Work" }],
  });
  db.customTrackingEntries.push({
    ...base("demo-earth-work-entry"), projectId, definitionId: earthWork.id,
    definition: customMetricSnapshot(earthWork), date: sampleDay, value: "",
    values: { [WORK_QUANTITY]: "12", [WORK_REMARKS]: "Pier footing excavation.", [WORK_REMOVED]: "No" },
  });
  for (const [days, quantity, remarks] of [[2, "19.5", "Excavated the east footing trench."], [4, "8", "Cleared the ramp to the foundation works."]] as const) {
    const date = dayAgo(days);
    db.customTrackingEntries.push({
      ...base(`demo-earth-work-${days}`, date), projectId, definitionId: earthWork.id,
      definition: customMetricSnapshot(earthWork), date, value: "",
      values: { [WORK_QUANTITY]: quantity, [WORK_REMARKS]: remarks, [WORK_REMOVED]: "No" },
    });
  }
  db.defaultTrackingEntries.push({
    ...base("demo-work-diary-entry"), projectId, metricId: "daily-work-notes",
    definition: defaultMetricConfiguration(db, projectId, "daily-work-notes"), date: sampleDay,
    values: { works: "Completed excavation for the pier footing.", remarks: "Illustrative demo entry." },
    diaryPhotos: [{
      id: "8a51be9e-219e-4483-9766-b39d6a9ea718",
      path: "/images/demo-earth-work.jpg",
      caption: "Pier footing excavation · illustrative demo photo",
    }],
  });
  const priorDiaryDay = dayAgo(3);
  db.defaultTrackingEntries.push({
    ...base("demo-prior-diary-entry", priorDiaryDay), projectId, metricId: "daily-work-notes",
    definition: defaultMetricConfiguration(db, projectId, "daily-work-notes"), date: priorDiaryDay,
    values: { date: priorDiaryDay, works: "Set out the next two footings.", remarks: "Checked levels with the site engineer." },
  });
  return db;
}
