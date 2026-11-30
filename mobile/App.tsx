import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert, AppState, BackHandler, Keyboard, Platform, StatusBar, TextInput, View, useColorScheme,
} from "react-native";
import { ChevronRight, UserRound } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { DailyActivity, JournalEntry, MachineryRegister, Metric, MetricGroup, Site, Startup, Workspace } from "./shared/contracts";
import { Attendance } from "./src/attendance";
import { apiUrl, errorMessage, local, MobileApi, RequestError, startupSiteKey, useResource } from "./src/client";
import type { DraftActions, FormGuard } from "./src/draft";
import type { AttendanceDraft } from "./src/draft-model";
import { DraftNotices, type DraftLaunch } from "./src/draft-notices";
import { DraftStorage } from "./src/draft-storage";
import { EntryTop } from "./src/entry-form";
import { Machinery, type MachineryEntry } from "./src/machinery";
import { Brand } from "./src/brand";
import { SiteJournal } from "./src/journal";
import { DockBackdrop, RegisterDirectory, SectionTabs, SiteHeader, SitePicker, type Section } from "./src/navigation";
import { OnSite } from "./src/operations";
import { QuickRecord } from "./src/quick-record";
import { ReferenceList } from "./src/reference-register";
import { useSiteAccess } from "./src/site-access";
import { Recording, type RecordingEntry } from "./src/recording";
import { Button, Copy, DockSpace, Failure, FieldLabel, Group, KeyboardShown, LoadingOutline, NativePreferences, Notice, Page, PageHeaderHeight, palettes,
  ScreenLayer, Sheet, SiteContentReady, Theme, Title, ui, useTheme } from "./src/ui";
import staging from "./staging.json";

type Appearance = "system" | "light" | "dark";
const sessionKey = "constat-field.session";
const themeKey = "constat-field.appearance";
type AttendanceRoute = { kind: "attendance"; date?: string; draft?: AttendanceDraft; recoveredSave?: boolean; startRecording?: boolean };
type RecordsRoute = { kind: "records"; metric: string; label?: string; entry?: RecordingEntry; initialDay?: string;
  fromAttendance?: boolean; chooseWorkItem?: "new" | "another"; nextWorkDay?: string; initialWorkItem?: { id: string; label: string }; };
type Detail = AttendanceRoute | { kind: "reference"; metric: Metric } | RecordsRoute |
  { kind: MachineryRegister; entry?: MachineryEntry; initialDay?: string };
type BrowseTab = Exclude<Section, "account">;
type BrowseRoute = {
  detail: Detail | null; attendanceReturn?: AttendanceRoute; attendanceHistory?: RecordsRoute;
  journal?: { returnDetail: RecordsRoute | null };
};
const browseRoot: BrowseRoute = { detail: null };
const browseTabs: BrowseTab[] = ["on-site", "registers"];
type GuardState = { dirty: boolean; busy: boolean; draft?: DraftActions };
const emptyGuard: GuardState = { dirty: false, busy: false };
const noGuard: FormGuard = () => {};

function SignIn({ accept }: { accept: (token: string) => Promise<void> }) {
  const color = useTheme();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const inputStyle = [ui.input, { color: color.text, borderColor: color.line, backgroundColor: color.surface }];

  async function signIn() {
    if (submitting.current) return;
    if (!email.trim() || !password) {
      setError("Enter your ConStat email address and password.");
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const { token } = await new MobileApi().request<{ token: string }>("/v1/session", {
        method: "POST", body: { email: email.trim().toLowerCase(), password },
      });
      await accept(token);
    } catch (error) {
      setError(errorMessage(error));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <Page contentContainerStyle={{ justifyContent: "center", width: "100%", maxWidth: 480, alignSelf: "center", padding: 24, gap: 26 }}>
    <Brand wordmarkOnly />
    <View style={{ gap: 5 }}>
      <Title>Sign in</Title>
      <Copy tone="muted">Use your existing ConStat account.</Copy>
    </View>
    <View style={{ gap: 16 }}>
      <View style={ui.stack}>
        <FieldLabel>Email address</FieldLabel>
        <TextInput testID="login-email" accessibilityLabel="Email address" value={email} onChangeText={setEmail} keyboardType="email-address"
          placeholder="you@company.com" placeholderTextColor={color.muted} keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
          autoCapitalize="none" autoCorrect={false} autoComplete="email" editable={!busy}
          returnKeyType="next" onSubmitEditing={() => passwordInput.current?.focus()} style={inputStyle} />
      </View>
      <View style={ui.stack}>
        <FieldLabel>Password</FieldLabel>
        <TextInput ref={passwordInput} testID="login-password" accessibilityLabel="Password" value={password} onChangeText={setPassword}
          secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" editable={!busy}
          keyboardAppearance={color.mode === "dark" ? "dark" : "light"}
          returnKeyType="go" onSubmitEditing={() => void signIn()} style={inputStyle} />
      </View>
      {!!error && <View accessibilityLiveRegion="polite"><Copy tone="error">{error}</Copy></View>}
      <Button testID="login-submit" label={busy ? "Signing in…" : "Sign in"} kind="primary" onPress={() => void signIn()} disabled={busy} />
    </View>
    <View style={{ alignItems: "center" }}><Copy tone="muted" small>{apiUrl === staging.apiUrl ? "ConStat Staging" : "ConStat"}</Copy></View>
  </Page>;
}

function Account({ profile, role, appearance, setAppearance, signOut }: {
  profile: Workspace["profile"]; role?: Site["role"]; appearance: Appearance;
  setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const color = useTheme();
  const [help, setHelp] = useState(false);
  return <Page contentContainerStyle={{ gap: 0 }}>
    <View style={[ui.centered, { gap: 5, paddingBottom: 20 }]}>
      <View style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: color.frame,
        alignItems: "center", justifyContent: "center", marginBottom: 6 }}>
        <UserRound size={32} strokeWidth={1.4} color={color.text} />
      </View>
      <Title>{profile.name}</Title>
      {!!role && <Copy tone="muted">{role}</Copy>}
      {profile.email !== profile.name && <Copy tone="muted" small>{profile.email}</Copy>}
    </View>
    <Group style={{ padding: 12, gap: 10 }}>
      <Title small>Appearance</Title>
      <View style={[ui.row, { gap: 2, borderWidth: 1, borderRadius: 8, borderColor: color.frame, padding: 2 }]}>
        {(["system", "light", "dark"] as const).map(mode =>
          <Button key={mode} testID={"appearance-" + mode} label={mode[0].toUpperCase() + mode.slice(1)} flex
            selected={appearance === mode} kind={appearance === mode ? "primary" : "text"} onPress={() => setAppearance(mode)} />)}
      </View>
    </Group>
    <Group style={{ paddingHorizontal: 12, paddingBottom: 10, marginTop: 12 }}>
      <Button label="Help" kind="text" leading trailingIcon={ChevronRight} onPress={() => setHelp(true)} />
      <Copy tone="muted" small>Contact your site administrator for site access or permissions.</Copy>
    </Group>
    <View style={{ paddingTop: 16 }}>
      <Button testID="account-sign-out" label="Sign out" onPress={signOut} />
    </View>
    {help && <Sheet title="Help" close={() => setHelp(false)}>
      <Copy>Ask your site administrator if you can’t see a site or tracking area. For attendance corrections outside your editing window, contact your Super Admin.</Copy>
    </Sheet>}
  </Page>;
}

function draftDetail({ draft, saved }: DraftLaunch): Detail {
  if (draft.kind === "attendance") return { kind: "attendance", date: draft.date, draft: saved ? undefined : draft, recoveredSave: saved };
  const entry = { id: saved || draft.revision ? draft.id : undefined, date: draft.date, editing: !saved, draft: saved ? undefined : draft };
  if (draft.kind === "records") return { kind: "records", metric: draft.register, initialDay: draft.date,
    entry: { ...entry, metric: draft.metric, saved } };
  return { kind: draft.kind, initialDay: draft.date, entry: { ...entry, justSaved: saved } };
}

function SiteShell({ api, workspace, site, chooseSite, appearance, setAppearance, signOut, drafts, launch, siteUnavailable, siteList, findDraftSites, access }: {
  api: MobileApi; workspace: Workspace; site?: Site; chooseSite: (siteId: string, launch?: DraftLaunch) => void;
  drafts: DraftStorage; launch?: DraftLaunch;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
  siteUnavailable: () => void;
  access: ReturnType<typeof useSiteAccess>;
  siteList: { loading: boolean; error?: string; retry: () => void };
  findDraftSites?: () => void;
}) {
  const [section, setSection] = useState<Section>("on-site");
  const [visited, setVisited] = useState<Section[]>(["on-site"]);
  const [routes, setRoutes] = useState<Record<BrowseTab, BrowseRoute>>(() => ({
    "on-site": launch ? { detail: draftDetail(launch) } : browseRoot, registers: browseRoot,
  }));
  const route = section === "account" ? browseRoot : routes[section];
  const { detail, journal } = route;
  const updateRoute = useCallback((tab: BrowseTab, update: BrowseRoute) => {
    setRoutes(current => ({ ...current, [tab]: update }));
  }, []);
  const [day, setDay] = useState(launch?.draft.date ?? workspace.today);
  const [selectingSite, setSelectingSite] = useState(false);
  const [quick, setQuick] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [dockHeight, setDockHeight] = useState(64);
  const dockBackdrop = useRef<ComponentRef<typeof View>>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [attendanceEditing, setAttendanceEditing] = useState<BrowseTab>();
  const attendanceBack = useRef<Partial<Record<BrowseTab, (() => void) | null>>>({});
  const attendanceControls = useMemo(() => Object.fromEntries(browseTabs.map(tab => [tab, {
    onEditing: (editing: boolean) => setAttendanceEditing(active => editing ? tab : active === tab ? undefined : active),
    registerBack: (action: (() => void) | null) => { attendanceBack.current[tab] = action; },
  }])) as Record<BrowseTab, { onEditing: (editing: boolean) => void; registerBack: (action: (() => void) | null) => void }>, []);
  const backTouch = useRef<{ x: number; y: number } | null>(null);
  const [refreshDaily, setRefreshDaily] = useState(0);
  const [refreshDrafts, setRefreshDrafts] = useState(0);
  const [registerRevisions, setRegisterRevisions] = useState<Record<string, number>>({});
  const rereadRegister = useCallback((metric: string) => {
    setRefreshDaily(value => value + 1);
    setRegisterRevisions(current => ({ ...current, [metric]: (current[metric] ?? 0) + 1 }));
  }, []);
  const rereadAttendance = useCallback(() => rereadRegister("attendance"), [rereadRegister]);
  const guards = useRef<Record<BrowseTab, GuardState>>({ "on-site": emptyGuard, registers: emptyGuard });
  const setGuards = useMemo(() => Object.fromEntries(browseTabs.map(tab => [tab, ((dirty, busy, draft) => {
    guards.current[tab] = { dirty, busy, draft };
  }) satisfies FormGuard])) as Record<BrowseTab, FormGuard>, []);
  const [leaving, setLeaving] = useState<{ tab: BrowseTab; navigate: () => void; action?: keyof DraftActions; error?: string }>();
  const handlingDraft = useRef(false);
  const refreshedDay = useRef(workspace.today);
  useEffect(() => {
    if (!access.ready) return;
    const previous = refreshedDay.current;
    refreshedDay.current = workspace.today;
    if (previous !== workspace.today && !Object.values(guards.current).some(guard => guard.dirty)) {
      setDay(selected => selected === previous ? workspace.today : selected);
    }
  }, [access.ready, workspace.today]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const onSite = section === "on-site" && !detail && !journal;
  const dailyError = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.code === "site_unavailable") siteUnavailable();
  }, [siteUnavailable]);
  const daily = useResource<DailyActivity>(api, site ? api.sitePath(site.id, "on-site", day) : null, refreshDaily, {
    enabled: onSite && access.ready, onError: dailyError,
  });
  const canQuickRecord = !!(access.ready && onSite && site && !site.readOnly && daily.data?.quickActions?.length &&
    day <= workspace.today && (!site.earliestRecordingDay || day >= site.earliestRecordingDay));
  const directory = section === "registers" && !detail && !journal;
  const metricGroups = useResource<MetricGroup[]>(api, site ? api.sitePath(site.id, "metrics") : null, 0, { enabled: directory && access.ready });
  const groups = useMemo(() => {
    // Both employee categories share a read-only register. The API checks each category grant.
    const isEmployeeRegister = (metric: Metric) => metric.id === "employees" || metric.id === "non-technical-employees";
    const employeeGroups = metricGroups.data?.filter(group => group.metrics.some(isEmployeeRegister));
    const employeeGroup = employeeGroups?.find(group => group.id === "Attendance") ?? employeeGroups?.[0];
    const employeeEntry = employeeGroup?.metrics.find(isEmployeeRegister);
    return metricGroups.data?.map(group => ({ ...group, metrics: group.metrics.flatMap(metric => {
      if (!isEmployeeRegister(metric)) return [metric];
      return metric === employeeEntry ? [{ ...metric, id: "employees", name: "Employees" }] : [];
    }) }));
  }, [metricGroups.data]);

  const navigate = useCallback((action: () => void) => {
    const guard = section === "account" ? emptyGuard : guards.current[section];
    if (guard.busy || handlingDraft.current) return;
    if (section === "account" || !guard.dirty) {
      action();
      return;
    }
    Keyboard.dismiss();
    setLeaving({ tab: section, navigate: action });
  }, [section]);

  async function leaveForm(action: keyof DraftActions) {
    if (!leaving || handlingDraft.current) return;
    const { draft, busy } = guards.current[leaving.tab];
    if (!draft || busy) return;
    handlingDraft.current = true;
    setLeaving({ ...leaving, error: undefined, action });
    try {
      await draft[action]();
      setLeaving(undefined);
      setRefreshDrafts(value => value + 1);
      leaving.navigate();
    } catch (error) {
      setLeaving({ tab: leaving.tab, navigate: leaving.navigate, error: errorMessage(error) });
    } finally {
      handlingDraft.current = false;
    }
  }

  function keepEditing() {
    if (!handlingDraft.current) setLeaving(undefined);
  }

  const closeDetail = useCallback(() => {
    Keyboard.dismiss();
    if (section === "account") { setSection("on-site"); return; }
    if (detail?.kind === "attendance") {
      const closeEditor = attendanceBack.current[section];
      if (closeEditor) { closeEditor(); return; }
      if (route.attendanceHistory) { updateRoute(section, { detail: route.attendanceHistory }); return; }
    }
    if (detail?.kind === "records") {
      if (detail.entry) {
        const { id, metric, editing, date, draft } = detail.entry;
        updateRoute(section, { ...route, detail: journal && (!editing || !id) ? null : {
          ...detail, entry: editing && id ? { id, metric, date: draft?.baseDate ?? date, editing: false } : undefined,
        } });
        return;
      }
      if (detail.fromAttendance) {
        updateRoute(section, { ...route, detail: route.attendanceReturn ?? { kind: "attendance" }, attendanceReturn: undefined });
        return;
      }
    }
    if ((detail?.kind === "diesel" || detail?.kind === "machinery-usage") && detail.entry) {
      const { id, editing, date, draft } = detail.entry;
      updateRoute(section, { detail: {
        ...detail, entry: editing && id ? { id, date: draft?.baseDate ?? date, editing: false } : undefined,
      } });
      return;
    }
    if (detail || journal) updateRoute(section, { detail: journal?.returnDetail ?? null });
    else setSection("on-site");
  }, [detail, journal, route, section, updateRoute]);
  const back = useCallback(() => navigate(closeDetail), [navigate, closeDetail]);

  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (detail || journal || section !== "on-site") { back(); return true; }
      return false;
    });
    return () => listener.remove();
  }, [back, detail, journal, section]);

  const editing = section !== "account" && (attendanceEditing === section && detail?.kind === "attendance" ||
    !!(detail && "entry" in detail && detail.entry?.editing));
  const selectSection = (next: Section) => navigate(() => {
    Keyboard.dismiss();
    if (next === section) {
      if (next !== "account" && (detail || journal)) updateRoute(next, browseRoot);
    } else {
      if (editing) closeDetail();
      if (!visited.includes(next)) setVisited([...visited, next]);
      setSection(next);
    }
    if (next !== section) access.revalidate();
  });
  function showRegister(next: Detail, tab: BrowseTab) {
    updateRoute(tab, { detail: next });
    setSection(tab);
  }
  function showJournal(tab: BrowseTab, returnDetail: RecordsRoute | null) {
    navigate(() => updateRoute(tab, { detail: null, journal: { returnDetail } }));
  }
  function diaryDetail(entry: JournalEntry): RecordsRoute {
    return { kind: "records", metric: "daily-work-notes", initialDay: entry.date,
      entry: { id: entry.id, date: entry.date, metric: "daily-work-notes", editing: false } };
  }
  function startRecord(id: string) {
    if (id === "attendance") showRegister({ kind: "attendance", date: day, startRecording: true }, "on-site");
    else if (id === "daily-machinery-usage") showRegister({
      kind: "machinery-usage", initialDay: day, entry: { date: day, editing: true },
    }, "on-site");
    else if (id === "work-log") showRegister({ kind: "records", metric: id, initialDay: day, chooseWorkItem: "new" }, "on-site");
    else showRegister({ kind: "records", metric: id, initialDay: day, entry: { metric: id, date: day, editing: true } }, "on-site");
  }
  function resume(resumed: DraftLaunch) {
    if (resumed.saved && resumed.draft.siteId === site?.id) {
      rereadRegister(resumed.draft.kind === "records" ? resumed.draft.register : resumed.draft.kind);
    }
    if (resumed.draft.siteId !== site?.id) chooseSite(resumed.draft.siteId, resumed);
    else showRegister(draftDetail(resumed), "on-site");
  }
  const selectDay = (next: string) => { if (next !== day) navigate(() => setDay(next)); };
  const openMetric = (metric: Metric) => navigate(() => {
    const screen = metric.screen;
    if (screen === "reference") showRegister({ kind: "reference", metric }, "registers");
    else if (screen === "records" || screen === "attendance") showRegister({ kind: "records", metric: metric.id, label: metric.name }, "registers");
    else if (screen !== "later") showRegister({ kind: screen }, "registers");
  });
  const reviewing = detail?.kind === "records" && !!detail.entry && !detail.entry.editing;

  function renderRecording(tab: BrowseTab, route: BrowseRoute, register: RecordsRoute, visible: boolean) {
    if (!site) return null;
    const setRecord = (next: Detail) => updateRoute(tab, { ...route, detail: next });
    return <Recording key={register.metric} api={api} site={site} metric={register.metric} label={register.label}
      today={workspace.today} initialDay={register.initialDay} entry={register.entry} chooseWorkItem={register.chooseWorkItem}
      nextWorkDay={register.nextWorkDay} initialWorkItem={register.initialWorkItem}
      refresh={registerRevisions[register.metric]}
      suspended={!visible} authorized={access.previouslyVerified}
      openAttendanceDay={register.metric === "attendance" && !register.fromAttendance ? date => {
        updateRoute(tab, { ...route, attendanceHistory: register, detail: { kind: "attendance", date, startRecording: true } });
      } : undefined}
      openJournal={register.metric === "daily-work-notes" ? () => showJournal(tab, register) : undefined}
      onGuard={setGuards[tab]} store={drafts} open={entry => setRecord({ ...register, entry, chooseWorkItem: undefined })}
      back={back} onSaved={(id, date, metric, another) => {
        rereadRegister(register.metric);
        const chooseWorkItem = another && register.metric === "work-log" ? "another" as const : undefined;
        setRecord({ ...register, chooseWorkItem, nextWorkDay: chooseWorkItem ? date : undefined,
          entry: chooseWorkItem ? undefined : another ? { metric, date, editing: true, afterSave: id, movement: register.entry?.movement }
            : { id, date, metric, editing: false, saved: true } });
      }} />;
  }

  function renderBrowse(tab: BrowseTab) {
    const route = routes[tab];
    const { detail, journal, attendanceReturn, attendanceHistory } = route;
    const visible = section === tab && access.ready;
    const configured = detail?.kind === "records" && detail.fromAttendance;
    const attendance = detail?.kind === "attendance" ? detail : configured ? attendanceReturn : undefined;
    const attendanceDay = attendance?.date ?? day;
    const register = journal ? journal.returnDetail : detail?.kind === "records" && !configured ? detail : attendanceHistory;
    const machinery = detail?.kind === "machinery-usage" || detail?.kind === "diesel" ? detail : undefined;
    return <ScreenLayer key={tab} hidden={!visible}><SiteContentReady.Provider value={visible}>
      <ScreenLayer hidden={!!detail || !!journal}>
        {tab === "on-site" ? site ? <OnSite
          drafts={<DraftNotices api={api} sites={workspace.sites} store={drafts} open={resume} active={visible && onSite}
            currentSiteId={site.id} accessRevision={access.revision} findSites={findDraftSites} refresh={refreshDrafts + refreshDaily} />}
          api={api} site={site} today={workspace.today} day={day} result={daily} selectDay={selectDay} enabled={visible && onSite}
          openAttendance={startRecording => showRegister({ kind: "attendance", date: day, startRecording }, tab)}
          openMachinery={id => showRegister({ kind: "machinery-usage", initialDay: day, entry: id ? { id, date: day, editing: false } : undefined }, tab)}
          openJournal={() => showJournal(tab, null)} openDiary={entry => showRegister(diaryDetail(entry), tab)}
          openRegisters={() => selectSection("registers")} quickRecord={canQuickRecord ? () => setQuick(true) : undefined}
          openRecord={(metric, initialWorkItem) => showRegister({ kind: "records", metric, initialDay: day, initialWorkItem }, tab)}
          startRecord={startRecord} />
          : <Page><Title>On site</Title><Notice>No accessible sites. Ask your site administrator for access.</Notice></Page>
          : <RegisterDirectory groups={groups ?? (site ? undefined : [])} loading={metricGroups.loading}
            error={metricGroups.error} reload={metricGroups.reload} pullRefresh={site ? { ...metricGroups, enabled: directory && access.ready } : undefined}
            openMetric={openMetric} accountId={workspace.profile.id} siteId={site?.id} visible={visible && directory} />}
      </ScreenLayer>
      {register && <ScreenLayer hidden={register !== detail}>{renderRecording(tab, route, register, visible && register === detail)}</ScreenLayer>}
      {site && journal && <ScreenLayer hidden={!!detail}>
        <SiteJournal api={api} site={site} today={workspace.today} enabled={access.previouslyVerified} active={visible && !detail} refresh={registerRevisions["daily-work-notes"] ?? 0}
          open={entry => updateRoute(tab, { ...route, detail: diaryDetail(entry) })} />
      </ScreenLayer>}
      {site && attendance && <ScreenLayer hidden={!!configured}>
        <Attendance key={attendanceDay + ":" + (attendance.draft?.key ?? "")} api={api} site={site} today={workspace.today} day={attendanceDay}
          selectDay={date => navigate(() => updateRoute(tab, { ...route, detail: { kind: "attendance", date } }))}
          onGuard={configured ? noGuard : setGuards[tab]} store={drafts} leave={navigate}
          restored={attendance.draft} recoveredSave={attendance.recoveredSave}
          {...attendanceControls[tab]} onSavedDay={rereadAttendance} startRecording={attendance.startRecording}
          openConfigured={(id, create) => updateRoute(tab, { ...route, attendanceReturn: attendance,
            detail: { kind: "records", metric: "attendance", fromAttendance: true, initialDay: attendanceDay, label: "Daily Attendance",
              entry: id || create ? { id, date: attendanceDay, metric: "attendance", editing: !!create } : undefined },
          })} />
      </ScreenLayer>}
      {site && detail?.kind === "reference" && <ReferenceList key={detail.metric.id} api={api} site={site} metric={detail.metric} />}
      {detail?.kind === "records" && (configured || journal) && renderRecording(tab, route, detail, visible)}
      {site && machinery && <Machinery key={machinery.kind} api={api} site={site} register={machinery.kind}
        authorized={access.previouslyVerified} suspended={!visible} today={workspace.today} initialDay={machinery.initialDay}
        entry={machinery.entry} refresh={registerRevisions[machinery.kind]} onGuard={setGuards[tab]} store={drafts}
        open={entry => updateRoute(tab, { detail: { ...machinery, entry } })} back={back} onSaved={(id, date, another) => {
          rereadRegister(machinery.kind);
          updateRoute(tab, { detail: { ...machinery,
            entry: another ? { date, editing: true, afterSave: id } : { id, date, editing: false, justSaved: true } } });
        }} />}
    </SiteContentReady.Provider></ScreenLayer>;
  }
  const browse = detail && !reviewing && !editing && !journal;
  return <PageHeaderHeight.Provider value={editing ? 0 : headerHeight}><DockSpace.Provider value={keyboard || editing ? 0 : dockHeight}>
    <KeyboardShown.Provider value={keyboard}>
    <View style={ui.fill}
      onTouchStart={event => {
        const { pageX, pageY } = event.nativeEvent;
        backTouch.current = Platform.OS === "ios" && (detail || journal) && pageX < 20 ? { x: pageX, y: pageY } : null;
      }}
      onTouchCancel={() => { backTouch.current = null; }}
      onTouchEnd={event => {
        const start = backTouch.current;
        backTouch.current = null;
        if (!start) return;
        const dx = event.nativeEvent.pageX - start.x;
        if (dx > 55 && Math.abs(event.nativeEvent.pageY - start.y) * 1.75 < dx) back();
      }}>
    {!editing && <View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
      <SiteHeader site={site} choose={() => {
        setSelectingSite(true);
        siteList.retry();
      }}
        back={detail || journal ? back : undefined} backLabel={browse ? section === "on-site" ? "On site" : "Registers" : undefined}
        backID={reviewing ? "record-detail-close" : undefined}
        detailTitle={reviewing && detail.metric === "accounts" ? "Daily Expenses" : undefined} />
    </View>}
    <DockBackdrop ref={dockBackdrop} style={ui.fill}>
      {!access.ready && section !== "account" && <Page header={editing ? <EntryTop close={back} /> : undefined}>
        <Title>{editing ? "Unfinished entry" : section === "registers" ? "Registers" : "On site"}</Title>
        {access.error ? <Failure message={access.error} retry={access.retry} /> : <LoadingOutline label="Checking site access…" />}
      </Page>}
      {browseTabs.filter(tab => visited.includes(tab)).map(renderBrowse)}
      {visited.includes("account") && <ScreenLayer hidden={section !== "account"}><SiteContentReady.Provider value={section === "account"}>
        <Account profile={workspace.profile} role={access.ready ? site?.role : undefined} appearance={appearance}
          setAppearance={setAppearance} signOut={() => navigate(signOut)} />
      </SiteContentReady.Provider></ScreenLayer>}
    </DockBackdrop>
    {!editing && !keyboard && <View pointerEvents="box-none" onLayout={event => setDockHeight(event.nativeEvent.layout.height + 9)}
      style={[ui.floatingInsets, { position: "absolute", bottom: 9 }]}>
      <SectionTabs active={section} select={selectSection} backdrop={access.ready || section === "account" ? dockBackdrop : undefined} />
    </View>}
    {quick && site && canQuickRecord && <QuickRecord api={api} site={site} day={day} close={() => setQuick(false)} record={startRecord} />}
    {selectingSite && <SitePicker current={site} sites={workspace.sites} close={() => setSelectingSite(false)} {...siteList}
      choose={option => {
        setSelectingSite(false);
        if (option.id !== site?.id) navigate(() => chooseSite(option.id));
      }} />}
    {leaving && <Sheet title="Unfinished entry" close={keepEditing}>
      <Copy tone="muted">Save a draft on this device to finish it later.</Copy>
      {leaving.error && <View accessibilityLiveRegion="polite"><Copy tone="error">{leaving.error}</Copy></View>}
      <Button testID="draft-save-and-leave" label={leaving.action === "save" ? "Saving draft…" : "Save draft and leave"}
        kind="primary" disabled={!!leaving.action} onPress={() => void leaveForm("save")} />
      <Button label="Keep editing" disabled={!!leaving.action} onPress={keepEditing} />
      <Button testID="draft-discard-and-leave" label={leaving.action === "discard" ? "Discarding…" : "Discard changes"}
        kind="text" disabled={!!leaving.action} onPress={() => void leaveForm("discard")} />
    </Sheet>}
  </View></KeyboardShown.Provider></DockSpace.Provider></PageHeaderHeight.Provider>;
}

function SiteSelection({ api, startup, siteUnavailable, ...account }: {
  api: MobileApi; startup: Startup; siteUnavailable: () => void;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: (store?: DraftStorage) => void;
}) {
  const [selection, setSelection] = useState<{ siteId?: string; launch?: DraftLaunch; accessVersion?: string }>(() => ({ siteId: startup.site?.id }));
  const [sitesRequested, setSitesRequested] = useState(false);
  const siteList = useResource<Workspace>(api, "/v1/workspace", 0, { enabled: sitesRequested });
  const requestSites = useCallback(() => setSitesRequested(true), []);
  const { retry: retrySites } = siteList;
  const openSites = useCallback(() => {
    requestSites();
    retrySites();
  }, [requestSites, retrySites]);
  const sites = useMemo(() => siteList.data?.sites ?? startup.sites ?? (startup.site ? [startup.site] : []),
    [siteList.data?.sites, startup.site, startup.sites]);
  const target = sites.find(item => item.id === selection.siteId) ?? sites.find(item => !item.readOnly) ?? sites[0];
  const drafts = useMemo(() => new DraftStorage(api, startup.profile.id), [api, startup.profile.id]);
  const flushDrafts = useCallback(() => drafts.flush(), [drafts]);
  const access = useSiteAccess(api, target, startup, siteUnavailable, flushDrafts);
  const { site } = access;
  useEffect(() => {
    const state = AppState.addEventListener("change", value => { if (value !== "active") drafts.flush(); });
    return () => { state.remove(); drafts.flush(); };
  }, [drafts]);
  useEffect(() => {
    if (access.ready) void api.rememberStartupSite(startup.profile.id, site?.id ?? null).catch(() => {});
  }, [api, startup.profile.id, site?.id, access.ready]);

  // Drop the previous site UI before rendering the next site.
  return <SiteShell key={(site?.id ?? "no-site") + ":" + (site?.accessVersion ?? "")} api={api}
    workspace={{ ...startup, today: access.today, sites }} site={site} siteList={{ ...siteList, retry: openSites }} access={access}
    findDraftSites={siteList.data || startup.sites ? undefined : requestSites}
    drafts={drafts} launch={selection.siteId === site?.id && selection.accessVersion === site?.accessVersion ? selection.launch : undefined}
    chooseSite={(siteId, launch) => {
      access.retry();
      setSelection({ siteId, launch, accessVersion: sites.find(option => option.id === siteId)?.accessVersion });
    }} siteUnavailable={siteUnavailable}
    {...account} signOut={() => account.signOut(drafts)} />;
}

function SignedIn({ api, savedSite, ...account }: {
  api: MobileApi; savedSite: string | null;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: (store?: DraftStorage) => void;
}) {
  const [result, setResult] = useState<{ api: MobileApi; data?: Startup; error?: string }>();
  const [attempt, setAttempt] = useState(0);
  const discoverSites = useRef(false);
  const siteUnavailable = useCallback(() => {
    discoverSites.current = true;
    api.resources.clear();
    setResult(undefined);
    setAttempt(current => current + 1);
  }, [api]);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const siteId = discoverSites.current ? null : await api.startupSite(savedSite).catch(() => null);
      if (controller.signal.aborted) return;
      const data = await api.request<Startup>("/v1/startup" +
        (siteId ? "?site=" + encodeURIComponent(siteId) : ""), { signal: controller.signal });
      if (controller.signal.aborted) return;
      if (data.site) api.acceptSiteAccess(data.site);
      else api.updateWorkValueAccess([]);
      if (data.site && data.activity) api.resources.prime(api.sitePath(data.site.id, "on-site", data.today), data.activity);
      if (data.sites) api.resources.prime("/v1/workspace", { profile: data.profile, today: data.today, sites: data.sites });
      void api.rememberDraftAccount(data.profile.id).catch(() => {});
      setResult({ api, data });
    })().catch(error => {
      if (!controller.signal.aborted) setResult({ api, error: errorMessage(error) });
    });
    return () => controller.abort();
  }, [api, attempt, savedSite]);

  const ready = result?.api === api ? result : undefined;
  if (ready?.data) return <SiteSelection api={api} key={ready.data.profile.id} startup={ready.data}
    siteUnavailable={siteUnavailable} {...account} />;
  return <StartupScreen label="Loading site activity…" error={ready?.error} retry={() => {
    setResult(undefined);
    setAttempt(current => current + 1);
  }} signOut={() => account.signOut()} />;
}

function StartupScreen({ label, error, retry, signOut }: {
  label: string; error?: string; retry?: () => void; signOut?: () => void;
}) {
  return <View style={ui.fill}>
    <SiteHeader loading />
    <DockSpace.Provider value={64}><Page>
      <Title>On site</Title>
      {error && retry ? <>
        <Failure message={error} retry={retry} />
        {signOut && <Button label="Sign out" kind="text" onPress={signOut} />}
      </> : <LoadingOutline label={label} />}
    </Page></DockSpace.Provider>
    <View style={[ui.floatingInsets, { position: "absolute", bottom: 9 }]}><SectionTabs active="on-site" disabled /></View>
  </View>;
}

function Root() {
  const systemTheme = useColorScheme();
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [session, setSession] = useState<{ token: string; api: MobileApi } | null>();
  const [savedSite, setSavedSite] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<"restore" | "clear">();
  const currentToken = useRef<string | null>(null);
  const signingOut = useRef(false);
  const mode = appearance === "system" ? (systemTheme === "dark" ? "dark" : "light") : appearance;
  const color = palettes[mode];
  const clearSession = useCallback(async () => {
    setSession(undefined);
    setStorageError(undefined);
    try {
      await local.remove(sessionKey);
      setSession(null);
    } catch {
      setStorageError("clear");
    }
  }, []);
  const expire = useCallback((expiredToken: string) => {
    if (currentToken.current !== expiredToken) return;
    currentToken.current = null;
    void clearSession();
  }, [clearSession]);
  const activateSession = useCallback((token: string | null) => {
    currentToken.current = token;
    setSession(token ? { token, api: new MobileApi(token, expire) } : null);
  }, [expire]);
  const restore = useCallback(async () => {
    try {
      const [savedToken, savedAppearance, hint] = await Promise.all([
        local.get(sessionKey), local.get(themeKey), local.get(startupSiteKey).catch(() => null),
      ]);
      if (savedAppearance === "dark" || savedAppearance === "light") setAppearance(savedAppearance);
      setSavedSite(hint);
      setStorageError(undefined);
      activateSession(savedToken);
    } catch {
      setStorageError("restore");
    }
  }, [activateSession]);
  useEffect(() => { void Promise.resolve().then(restore); }, [restore]);

  async function signOut(store?: DraftStorage) {
    if (!session || signingOut.current) return;
    const { token, api } = session;
    signingOut.current = true;
    try {
      let drafts = store;
      let count: number;
      try {
        if (!drafts) {
          const profile = await api.draftAccount();
          if (profile) drafts = new DraftStorage(api, profile);
        }
        count = await drafts?.count() ?? 0;
      } catch {
        Alert.alert("Couldn’t check unfinished drafts", "Try signing out again.");
        return;
      }
      if (currentToken.current !== token) return;
      if (count > 0 && !await new Promise<boolean>(confirm => {
        Alert.alert("Sign out?", `${count} unfinished ${count === 1 ? "draft" : "drafts"} will be removed from this device.`, [
          { text: "Go back", style: "cancel", onPress: () => confirm(false) },
          { text: "Sign out and remove drafts", style: "destructive", onPress: () => confirm(true) },
        ], { cancelable: true, onDismiss: () => confirm(false) });
      })) return;
      if (currentToken.current !== token) return;
      try {
        await drafts?.clear();
        await api.forgetDraftAccount();
      } catch {
        Alert.alert("Couldn’t clear unfinished entries", "Try signing out again to clear the local copies.");
        return;
      }
      api.resources.clear();
      void api.request("/v1/session", { method: "DELETE" }).catch(() => {});
      expire(token);
    } finally {
      signingOut.current = false;
    }
  }

  return <Theme.Provider value={color}><SafeAreaView style={[ui.fill, { backgroundColor: color.background }]}>
    <StatusBar barStyle={mode === "dark" ? "light-content" : "dark-content"} />
    {storageError ? <Failure message={storageError === "restore" ? "Couldn’t open secure storage. Try again."
      : "Couldn’t clear the saved session. Try again."}
      retry={() => {
        setStorageError(undefined);
        void (storageError === "restore" ? restore() : clearSession());
      }} />
      : session === undefined ? <StartupScreen label="Opening ConStat…" />
      : session ? <SignedIn api={session.api} savedSite={savedSite} appearance={appearance} signOut={signOut} setAppearance={value => {
        setAppearance(value);
        void local.set(themeKey, value).catch(() => {});
      }} /> : <SignIn accept={async next => {
        try {
          await local.set(sessionKey, next);
        } catch {
          void new MobileApi(next).request("/v1/session", { method: "DELETE" }).catch(() => {});
          throw new Error("Couldn’t store your session securely. Try again.");
        }
        setSavedSite(null);
        activateSession(next);
      }} />}
  </SafeAreaView></Theme.Provider>;
}

export default function App() {
  return <SafeAreaProvider><NativePreferences><Root /></NativePreferences></SafeAreaProvider>;
}
