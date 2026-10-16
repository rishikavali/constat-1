import { operationalErrorMessage } from "@/lib/supabase/operations";
import { describe, expect, it } from "vitest";
import { Repository } from "@/lib/repository";
import { createSeed } from "@/lib/seed";
import { defaultMetricConfiguration, type DefaultMetricId } from "@/lib/default-tracking";
import { recordedMaterialStock } from "@/lib/versioned-tracking";
import { siteTrackingWorkspace } from "@/lib/tracking-workspace";
const day="2026-10-16", stamp=day+"T00:00:00Z";
function setup() {
 const db=createSeed("data:image/png;base64,test"); db.transactions=[];db.labour=[];db.defaultTrackingEntries=[];
 db.projects.push({...db.projects[0],id:"other"});
 const r=new Repository({read:()=>null,write:()=>{}});r.setAccessProvider(()=>({role:"Super Admin",projectIds:[]}));r.replace(db);
 const site=db.projects[0].id;
 const config=(id:DefaultMetricId)=>defaultMetricConfiguration(r.getSnapshot(),site,id);
 const native=(id:string,type:"Received"|"Consumed",quantity:number)=>({id,projectId:site,createdAt:stamp,updatedAt:stamp,date:day,material:"Steel" as const,type,quantity,supplier:"",reference:"",vehicle:"",notes:"",area:"" as const,legacyAreaMissing:false});
 const entry=(id:string,metricId:DefaultMetricId,values:Record<string,string>)=>({id,projectId:site,metricId,definition:config(metricId),date:day,createdAt:stamp,updatedAt:stamp,values:{date:day,...values}});
 return {r,site,config,native,entry};
}
describe("combined original/versioned tracking integrity",()=>{
 it("blocks deleting the original receipt funding versioned consumption",()=>{
  const {r,site,native,entry}=setup();r.save("transactions",native("receipt","Received",10));
  r.save("defaultTrackingEntries",entry("use","steel",{type:"Consumed",quantity:"5"}));
  expect(()=>r.remove("transactions","receipt")).toThrow(/stock below zero/);
  expect(recordedMaterialStock(r.getSnapshot(),site,"steel")[0].available).toBe(5);
 });
 it("allows original consumption to use a compatible versioned receipt",()=>{
  const {r,site,native,entry}=setup();r.save("transactions",native("receipt","Received",5));r.save("transactions",native("use","Consumed",5));
  r.save("defaultTrackingEntries",entry("more","steel",{type:"Received",quantity:"10"}));
  r.save("transactions",native("use","Consumed",10));
  expect(recordedMaterialStock(r.getSnapshot(),site,"steel")[0].available).toBe(5);
  expect(()=>r.remove("defaultTrackingEntries","more")).toThrow(/stock below zero/);
  expect(()=>r.save("defaultTrackingEntries",entry("more","steel",{type:"Received",quantity:"4"}))).toThrow(/Insufficient stock/);
 });
 it("validates old and new material buckets on edits and keeps other sites separate",()=>{
  const {r,native,entry}=setup();r.save("transactions",native("receipt","Received",10));r.save("defaultTrackingEntries",entry("use","steel",{type:"Consumed",quantity:"5"}));
  expect(()=>r.save("transactions",{...native("receipt","Received",10),material:"Cement"})).toThrow(/stock below zero/);
  expect(()=>r.save("transactions",{...native("receipt","Received",10),projectId:"other"})).toThrow(/stock below zero/);
 });
 it("checks non-original units on receipt deletion, without converting bags",()=>{
  const {r,site,config,entry}=setup();
  r.save("defaultTrackingEntries",entry("bags","cement",{type:"Received",quantity:"50"}));
  r.save("trackingWorkspaces",{...siteTrackingWorkspace(r.getSnapshot(),site),defaultMetricOverrides:[{...config("cement"),parameters:config("cement").parameters.map(p=>p.id==="quantity"?{...p,unit:"kg"}:p)}]});
  r.save("defaultTrackingEntries",entry("kg","cement",{type:"Received",quantity:"10"}));r.save("defaultTrackingEntries",entry("use","cement",{type:"Consumed",quantity:"5"}));
  expect(()=>r.remove("defaultTrackingEntries","kg")).toThrow(/stock below zero/);
 });
 it("renamed headcounts retain per-day uniqueness across both workflows and edits",()=>{
  const {r,site,config,entry}=setup();
  r.save("trackingWorkspaces",{...siteTrackingWorkspace(r.getSnapshot(),site),defaultMetricOverrides:[{...config("labour"),parameters:config("labour").parameters.map(p=>p.id==="count"?{...p,name:"Crew count"}:p)}]});
  const first=entry("first","labour",{count:"0"});r.save("defaultTrackingEntries",first);
  expect(()=>r.save("defaultTrackingEntries",entry("second","labour",{count:"10"}))).toThrow(/Edit the existing count/);
  expect(()=>r.save("labour",{id:"native",projectId:site,date:day,count:10,notes:"",createdAt:stamp,updatedAt:stamp})).toThrow(/Edit the existing count/);
  r.save("defaultTrackingEntries",{...first,values:{...first.values,count:"10"}});
  const second={...entry("second","labour",{count:"10",date:"2026-10-15"}),date:"2026-10-15"};r.save("defaultTrackingEntries",second);
  expect(()=>r.save("defaultTrackingEntries",{...second,date:day,values:{...second.values,date:day}})).toThrow(/Edit the existing count/);
  expect(()=>r.save("defaultTrackingEntries",{...first,values:{...first.values,count:"0.5"}})).toThrow(/whole number/);
 });
 it("original counts prevent versioned duplicates, while different units remain flexible",()=>{
  const {r,site,config,entry}=setup();r.save("labour",{id:"old",projectId:site,date:day,count:10,notes:"",createdAt:stamp,updatedAt:stamp});
  expect(()=>r.save("defaultTrackingEntries",entry("new","labour",{count:"10"}))).toThrow(/Edit the existing count/);
  r.save("trackingWorkspaces",{...siteTrackingWorkspace(r.getSnapshot(),site),defaultMetricOverrides:[{...config("labour"),parameters:config("labour").parameters.map(p=>p.id==="count"?{...p,unit:"hours"}:p)}]});
  r.save("defaultTrackingEntries",entry("hours1","labour",{count:"10"}));r.save("defaultTrackingEntries",entry("hours2","labour",{count:"10"}));
  expect(r.getSnapshot().defaultTrackingEntries).toHaveLength(2);
 });
});

it("keeps the server daily-count instruction visible after a concurrent rejection", () => {
 expect(operationalErrorMessage({code:"23505",message:"Labour count already exists for this site and date. Edit the existing count."})).toContain("Edit the existing count");
});
