import { describe, it, expect } from "vitest";
import { createSeed } from "@/lib/seed";
import { Repository } from "@/lib/repository";
import {
  defaultMetricConfiguration,
  defaultTrackingCatalog,
  defaultMetricSummaries,
  type DefaultMetricId,
} from "@/lib/default-tracking";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
import {
  configuredMaterialInventory,
  recordedMaterialStock,
  flexibleTemplate,
  trackingConsequences,
  validateVersionedValues,
  versionedEntryPayload,
} from "@/lib/versioned-tracking";
import { statistics } from "@/lib/statistics";
const setup = () => {
  let raw: string | null = null;
  const repo = new Repository({
    read: () => raw,
    write: (value) => {
      raw = value;
    },
  });
  repo.setAccessProvider(() => ({ role: "Super Admin", projectIds: [] }));
  const seed = createSeed("data:image/jpeg;base64,test");
  seed.labour = [{ ...seed.labour[0], date: "2026-10-14" }];
  seed.transactions = [];
  seed.projects.push({ ...seed.projects[0], id: "site-b" });
  repo.replace(seed);
  return { repo, site: seed.projects[0].id };
};
function configure(
  repo: Repository,
  site: string,
  id: DefaultMetricId,
  change: (
    config: ReturnType<typeof defaultMetricConfiguration>,
  ) => ReturnType<typeof defaultMetricConfiguration>,
) {
  const db = repo.getSnapshot(),
    settings = siteTrackingWorkspace(db, site);
  repo.save("trackingWorkspaces", {
    ...settings,
    defaultMetricOverrides: [
      ...(settings.defaultMetricOverrides ?? []).filter((c) => c.id !== id),
      change(defaultMetricConfiguration(db, site, id)),
    ],
  });
  return defaultMetricConfiguration(repo.getSnapshot(), site, id);
}
const entry = (
  site: string,
  definition: ReturnType<typeof defaultMetricConfiguration>,
  values: Record<string, string>,
  id = "entry",
) => ({
  id,
  projectId: site,
  metricId: definition.id as DefaultMetricId,
  definition,
  values,
  date: "2026-10-14",
  createdAt: "2026-10-14T06:00:00Z",
  updatedAt: "2026-10-14T06:00:00Z",
});
describe("Labour Count / Day complete versioned path", () => {
  it("retains original zero headcount and original definition through type, unit, order and removal edits", () => {
    const { repo, site } = setup();
    const old = repo.getSnapshot().labour[0];
    repo.save("labour", { ...old, count: 0 });
    const v2 = configure(repo, site, "labour", (config) => ({
      ...config,
      parameters: config.parameters
        .map((p) =>
          p.id === "count"
            ? {
                ...p,
                name: "Crew notes",
                dataType: "text" as const,
                unit: "",
                required: false,
              }
            : p,
        )
        .reverse(),
    }));
    expect(v2.version).toBe(2);
    expect(flexibleTemplate(v2)).toBe(true);
    expect(trackingConsequences(v2).join(" ")).toContain(
      "headcount calculation is disabled",
    );
    repo.save(
      "defaultTrackingEntries",
      entry(site, v2, { date: "2026-10-14", count: "Many", notes: "" }),
    );
    const v3 = configure(repo, site, "labour", (config) => ({
      ...config,
      parameters: config.parameters.filter((p) => p.id !== "count"),
    }));
    expect(v3.version).toBe(3);
    expect(repo.getSnapshot().labour[0]).toMatchObject({
      count: 0,
      trackingDefinition: {
        parameters: expect.arrayContaining([
          expect.objectContaining({
            id: "count",
            dataType: "number",
            unit: "people",
          }),
        ]),
      },
    });
    const saved = repo.getSnapshot().defaultTrackingEntries[0];
    repo.save("defaultTrackingEntries", {
      ...saved,
      values: { ...saved.values, count: "Few" },
    });
    expect(
      repo
        .getSnapshot()
        .defaultTrackingEntries[0].definition.parameters.find(
          (p) => p.id === "count",
        )?.dataType,
    ).toBe("text");
    repo.reload();
    expect(repo.getSnapshot().defaultTrackingEntries[0].values.count).toBe(
      "Few",
    );
    expect(
      defaultMetricConfiguration(repo.getSnapshot(), "site-b", "labour")
        .version,
    ).toBe(1);
    expect(
      statistics(repo.getSnapshot(), site, "2026-10-14", "2026-10-14")
        .labourers,
    ).toBe(0);
  });
  it("keeps incompatible numeric units separate, including genuine zero", () => {
    const { repo, site } = setup();
    const bags = configure(repo, site, "cement", (c) => ({
      ...c,
      parameters: c.parameters.map((p) =>
        p.id === "quantity" ? { ...p, showOnDashboard: true } : p,
      ),
    }));
    repo.save(
      "defaultTrackingEntries",
      entry(
        site,
        bags,
        { date: "2026-10-14", type: "Received", quantity: "20" },
        "bags",
      ),
    );
    const kg = configure(repo, site, "cement", (c) => ({
      ...c,
      parameters: c.parameters.map((p) =>
        p.id === "quantity" ? { ...p, unit: "kg" } : p,
      ),
    }));
    repo.save(
      "defaultTrackingEntries",
      entry(
        site,
        kg,
        { date: "2026-10-14", type: "Received", quantity: "10" },
        "kg",
      ),
    );
    const totals = defaultMetricSummaries(
      repo.getSnapshot(),
      site,
      "2026-10-14",
      "2026-10-14",
    );
    expect(totals).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ unit: "bags", total: 20 }),
        expect.objectContaining({ unit: "kg", total: 10 }),
      ]),
    );
    expect(() =>
      repo.save(
        "defaultTrackingEntries",
        entry(
          site,
          kg,
          { date: "2026-10-14", type: "Consumed", quantity: "11" },
          "over",
        ),
      ),
    ).toThrow(/Insufficient stock/);
  });
  it("validates the original structure on edits and rejects changing historical configuration", () => {
    const { repo, site } = setup();
    const config = configure(repo, site, "labour", (c) => ({
      ...c,
      parameters: [
        {
          id: "count",
          name: "Ready",
          dataType: "yes_no",
          unit: "",
          required: true,
          showOnDashboard: false,
        },
      ],
    }));
    expect(() => validateVersionedValues(config, { count: "1" })).toThrow();
    repo.save("defaultTrackingEntries", entry(site, config, { count: "Yes" }));
    expect(() =>
      repo.save(
        "defaultTrackingEntries",
        entry(site, { ...config, version: 99 }, { count: "Yes" }),
      ),
    ).toThrow(/Historical/);
  });
});
for (const id of Object.keys(defaultTrackingCatalog) as DefaultMetricId[])
  it(`${id}: permits a fully replaced template with stable metric identity and isolated settings`, () => {
    const { repo, site } = setup();
    const version = configure(repo, site, id, (c) => ({
      ...c,
      name: "Site " + id,
      group: "Accounts",
      parameters: [
        {
          id: "a",
          name: "Notes",
          dataType: "text",
          unit: "",
          required: false,
          showOnDashboard: false,
        },
        {
          id: "b",
          name: "Quantity",
          dataType: "number",
          unit: "kg",
          required: true,
          showOnDashboard: true,
        },
        {
          id: "c",
          name: "Ready",
          dataType: "yes_no",
          unit: "",
          required: false,
          showOnDashboard: false,
        },
        {
          id: "d",
          name: "Day",
          dataType: "date",
          unit: "",
          required: false,
          showOnDashboard: false,
        },
      ],
    }));
    repo.save(
      "defaultTrackingEntries",
      entry(site, version, {
        a: "Some text",
        b: "0",
        c: "No",
        d: "2026-10-14",
      }),
    );
    repo.reload();
    expect(
      defaultMetricConfiguration(repo.getSnapshot(), site, id),
    ).toMatchObject({ id, name: "Site " + id, version: 2 });
    expect(repo.getSnapshot().defaultTrackingEntries[0].values.b).toBe("0");
    expect(
      defaultMetricConfiguration(repo.getSnapshot(), "site-b", id).parameters,
    ).toEqual(defaultTrackingCatalog[id].parameters);
  });

describe("Diesel versioned forms without photo inputs", () => {
  it("accepts a required-rate entry without photos and rejects a negative rate", () => {
    const { repo, site } = setup();
    const config = defaultMetricConfiguration(repo.getSnapshot(), site, "diesel");
    const values = { date: "2026-10-14", machineId: repo.getSnapshot().machines[0].id,
      litres: "45", costPerLitre: "95", meterReading: "1248" };
    expect(() => validateVersionedValues(config, values)).not.toThrow();
    repo.save("defaultTrackingEntries", entry(site, config, values, "no-photo-diesel"));
    expect(repo.getSnapshot().defaultTrackingEntries.find(row => row.id === "no-photo-diesel")?.values).toMatchObject(values);
    expect(() => validateVersionedValues(config, { ...values, costPerLitre: "-1" })).toThrow(/Rate/);
  });
});

it("material inventory keeps historical units separate and hides disabled stock calculations", () => {
  const { repo, site } = setup();
  const bags = configure(repo, site, "cement", (c) => c);
  repo.save(
    "defaultTrackingEntries",
    entry(
      site,
      bags,
      { date: "2026-10-14", type: "Received", quantity: "20" },
      "bags",
    ),
  );
  const kg = configure(repo, site, "cement", (c) => ({
    ...c,
    parameters: c.parameters.map((p) =>
      p.id === "quantity" ? { ...p, unit: "kg" } : p,
    ),
  }));
  repo.save(
    "defaultTrackingEntries",
    entry(
      site,
      kg,
      { date: "2026-10-14", type: "Received", quantity: "10" },
      "kg",
    ),
  );
  expect(configuredMaterialInventory(repo.getSnapshot(), site)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        material: "Cement",
        unit: "bags",
        available: 20,
        count: 1,
      }),
      expect.objectContaining({
        material: "Cement",
        unit: "kg",
        available: 10,
        count: 1,
      }),
    ]),
  );
  configure(repo, site, "cement", (c) => ({
    ...c,
    parameters: c.parameters.filter((p) => p.id !== "quantity"),
  }));
  expect(
    configuredMaterialInventory(repo.getSnapshot(), site).some(
      (r) => r.material === "Cement",
    ),
  ).toBe(false);
});

it("keeps a site's renamed material, custom unit, stock, and hidden receipt history through edits and reload", () => {
  const { repo, site } = setup();
  const material = configure(repo, site, "cement", (config) => ({
    ...config,
    name: "Site mortar mix",
    parameters: config.parameters.map((field) => field.id === "quantity" ? { ...field, unit: "drums" } : field),
  }));
  const receipt = entry(site, material, {
    date: "2026-10-14", type: "Received", quantity: "12", supplier: "Test supplier",
    reference: "TEST-1", vehicle: "Historic vehicle", notes: "Earlier receipt",
  }, "receipt");
  repo.save("defaultTrackingEntries", receipt);
  repo.save("defaultTrackingEntries", entry(site, material, {
    date: "2026-10-14", type: "Consumed", quantity: "2", notes: "Used on site",
  }, "consumption"));
  expect(recordedMaterialStock(repo.getSnapshot(), site, "cement")).toEqual([
    expect.objectContaining({ unit: "drums", available: 10 }),
  ]);
  repo.save("defaultTrackingEntries", {
    ...receipt,
    values: versionedEntryPayload(material, { ...receipt.values, quantity: "13" }, false),
  });
  repo.reload();
  const saved = repo.getSnapshot().defaultTrackingEntries.find((row) => row.id === "receipt")!;
  expect(saved.definition.name).toBe("Site mortar mix");
  expect(saved.definition.parameters.find((field) => field.id === "quantity")?.unit).toBe("drums");
  expect(saved.values).toMatchObject({ quantity: "13", supplier: "Test supplier", reference: "TEST-1", vehicle: "Historic vehicle", notes: "Earlier receipt" });
  expect(recordedMaterialStock(repo.getSnapshot(), site, "cement")).toEqual([
    expect.objectContaining({ unit: "drums", available: 11 }),
  ]);
});

it("demo deletion follows versioned machine and employee dependencies after metric placement changes", () => {
  const {repo,site} = setup();
  const param = (id:string) => ({id,name:id,dataType:"text" as const,unit:"",required:false,showOnDashboard:false});
  for (const id of ["machinery","employees","diesel","attendance"] as const) {
    const field = id === "diesel" ? "machineId" : id === "attendance" ? "employeeId" : "name";
    const config = configure(repo,site,id,c=>({...c,group:"Accounts",parameters:[param(field)]}));
    repo.save("defaultTrackingEntries", entry(site,config,{[field]: id === "diesel" ? "version-machine" : id === "attendance" ? "version-employee" : "Fixture"},id === "machinery" ? "version-machine" : id === "employees" ? "version-employee" : "version-"+id));
  }
  repo.save("trackingWorkspaces",{...siteTrackingWorkspace(repo.getSnapshot(),site),hiddenItems:["machinery","employees"]});
  const machines = repo.previewTrackingDeletion(site,{kind:"metric",id:"machinery"});
  repo.permanentlyDeleteTracking(site,{kind:"metric",id:"machinery"},machines.signature);
  expect(repo.getSnapshot().defaultTrackingEntries.map(r=>r.id)).toEqual(["version-employee","version-attendance"]);
  const employees = repo.previewTrackingDeletion(site,{kind:"metric",id:"employees"});
  repo.permanentlyDeleteTracking(site,{kind:"metric",id:"employees"},employees.signature);
  expect(repo.getSnapshot().defaultTrackingEntries).toEqual([]);
});
