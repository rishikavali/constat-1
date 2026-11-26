import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert, AppState, BackHandler, Keyboard, Platform, StatusBar, TextInput, View, useColorScheme,
} from "react-native";
import { ChevronRight, UserRound } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { MachineryRegister, Metric, MetricGroup, Site, Startup, Workspace } from "./shared/contracts";
import { Attendance } from "./src/attendance";
import { apiUrl, errorMessage, local, MobileApi, startupSiteKey, useResource } from "./src/client";
import type { FormGuard } from "./src/draft";
import type { AttendanceDraft } from "./src/draft-model";
import { DraftNotices, type DraftLaunch } from "./src/draft-notices";
import { DraftStorage } from "./src/draft-storage";
import { Machinery, type MachineryEntry } from "./src/machinery";
import { Brand } from "./src/brand";
import { RegisterDirectory, SectionTabs, SiteHeader, SitePicker, type Section } from "./src/navigation";
import { OnSite } from "./src/operations";
import { ReferenceList } from "./src/reference-register";
import { Recording, type RecordingEntry } from "./src/recording";
import { Button, Copy, Failure, FieldLabel, Loading, Notice, Page, PageHeaderHeight, palettes, ScreenLayer, Sheet, Theme, Title, ui, useTheme } from "./src/ui";
import staging from "./staging.json";

type Appearance = "system" | "light" | "dark";
const sessionKey = "constat-field.session";
const themeKey = "constat-field.appearance";
type AttendanceRoute = { kind: "attendance"; draft?: AttendanceDraft; recoveredSave?: boolean };
type Detail = AttendanceRoute | { kind: "reference"; metric: Metric } |
  { kind: MachineryRegister; entry?: MachineryEntry; refresh?: number } |
  { kind: "records"; metric: string; label?: string; entry?: RecordingEntry; fromAttendance?: boolean; chooseWorkItem?: boolean; refresh?: number };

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
    <View style={{ paddingVertical: 16, gap: 10, borderTopWidth: 1, borderColor: color.line }}>
      <Title small>Appearance</Title>
      <View style={[ui.row, { gap: 2, borderWidth: 1, borderRadius: 8, borderColor: color.frame, padding: 2 }]}>
        {(["system", "light", "dark"] as const).map(mode =>
          <Button key={mode} testID={"appearance-" + mode} label={mode[0].toUpperCase() + mode.slice(1)} flex
            selected={appearance === mode} kind={appearance === mode ? "primary" : "text"} onPress={() => setAppearance(mode)} />)}
      </View>
    </View>
    <View style={{ paddingBottom: 16, borderTopWidth: 1, borderColor: color.line }}>
      <Button label="Help" kind="text" leading trailingIcon={ChevronRight} onPress={() => setHelp(true)} />
      <Copy tone="muted" small>Contact your site administrator for site access or permissions.</Copy>
    </View>
    <View style={{ paddingTop: 16, borderTopWidth: 1, borderColor: color.line }}>
      <Button testID="account-sign-out" label="Sign out" onPress={signOut} />
    </View>
    {help && <Sheet title="Help" close={() => setHelp(false)}>
      <Copy>Ask your site administrator if you can’t see a site or tracking area. For attendance corrections outside your editing window, contact your Super Admin.</Copy>
    </Sheet>}
  </Page>;
}

function draftDetail({ draft, saved }: DraftLaunch): Detail {
  if (draft.kind === "attendance") return { kind: "attendance", draft: saved ? undefined : draft, recoveredSave: saved };
  const entry = { id: saved || draft.revision ? draft.id : undefined, editing: !saved, draft: saved ? undefined : draft };
  if (draft.kind === "records") return { kind: "records", metric: draft.register, fromAttendance: draft.register === "attendance",
    entry: { ...entry, metric: draft.metric, saved } };
  return { kind: draft.kind, entry: { ...entry, justSaved: saved } };
}

function SiteShell({ api, workspace, site, chooseSite, appearance, setAppearance, signOut, drafts, launch, siteUnavailable, siteList }: {
  api: MobileApi; workspace: Workspace; site?: Site; chooseSite: (siteId: string, launch?: DraftLaunch) => void;
  drafts: DraftStorage; launch?: DraftLaunch;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
  siteUnavailable: () => void;
  siteList: { loading: boolean; error?: string; retry: () => void };
}) {
  const [section, setSection] = useState<Section>(launch ? "registers" : "on-site");
  const [origin, setOrigin] = useState<"on-site" | "registers">(launch ? "on-site" : "registers");
  const [detail, setDetail] = useState<Detail | null>(() => launch ? draftDetail(launch) : null);
  const [attendanceReturn, setAttendanceReturn] = useState<AttendanceRoute>();
  const [day, setDay] = useState(launch?.draft.date ?? workspace.today);
  const [selectingSite, setSelectingSite] = useState(false);
  const [headerHeight, setHeaderHeight] = useState(0);
  const [keyboard, setKeyboard] = useState(false);
  const [attendanceEditing, setAttendanceEditing] = useState(false);
  const attendanceBack = useRef<(() => void) | null>(null);
  const [refreshDaily, setRefreshDaily] = useState(0);
  const rereadDaily = useCallback(() => setRefreshDaily(value => value + 1), []);
  const hasSite = !!site;
  const retrySiteList = siteList.retry;

  useEffect(() => {
    let backgrounded = AppState.currentState === "background";
    const listener = AppState.addEventListener("change", state => {
      if (state === "background") backgrounded = true;
      if (state === "active" && backgrounded) {
        backgrounded = false;
        rereadDaily();
        if (!hasSite) retrySiteList();
      }
    });
    return () => listener.remove();
  }, [hasSite, rereadDaily, retrySiteList]);

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", () => setKeyboard(true));
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  const onSite = section === "on-site";
  const directory = section === "registers" && !detail;
  const metricGroups = useResource<MetricGroup[]>(api, site ? api.sitePath(site.id, "metrics") : null, 0, { enabled: directory });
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

  const guard = useRef<{ dirty: boolean; busy: boolean; discard?: () => Promise<void> }>({ dirty: false, busy: false });
  const setGuard = useCallback<FormGuard>((dirty, busy, discard) => { guard.current = { dirty, busy, discard }; }, []);
  const discardingNow = useRef(false);
  const navigate = useCallback((action: () => void) => {
    if (guard.current.busy || discardingNow.current) return;
    if (!guard.current.dirty) {
      action();
      return;
    }
    Alert.alert("Discard changes?", "Your unsaved changes will be cleared.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: () => {
        if (discardingNow.current) return;
        discardingNow.current = true;
        void (guard.current.discard?.() ?? Promise.resolve()).then(action, error => {
          Alert.alert("Draft kept", errorMessage(error));
        }).finally(() => { discardingNow.current = false; });
      } },
    ]);
  }, []);

  const back = useCallback(() => {
    if (detail?.kind === "attendance" && attendanceBack.current) {
      attendanceBack.current();
      return;
    }
    navigate(() => {
      Keyboard.dismiss();
      if (detail?.kind === "records" || detail?.kind === "diesel" || detail?.kind === "machinery-usage") {
        const draft = detail.entry?.draft;
        if (draft?.revision) setDay(draft.baseDate);
        if (detail.kind === "records" && detail.entry) {
          const { id, metric, editing } = detail.entry;
          setDetail({ ...detail, entry: editing && id ? { id, metric, editing: false } : undefined });
          return;
        }
        if (detail.kind === "records" && detail.fromAttendance) {
          setDetail(attendanceReturn ?? { kind: "attendance" });
          setAttendanceReturn(undefined);
          return;
        }
        if (detail.kind !== "records" && detail.entry) {
          const { id, editing } = detail.entry;
          setDetail({ ...detail, entry: editing && id ? { id, editing: false } : undefined });
          return;
        }
      }
      setDetail(null);
      setSection(detail ? origin : "on-site");
    });
  }, [attendanceReturn, detail, navigate, origin]);

  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (detail || section !== "on-site") { back(); return true; }
      return false;
    });
    return () => listener.remove();
  }, [back, detail, section]);

  const selectSection = (next: Section) => navigate(() => {
    setDetail(null);
    setAttendanceReturn(undefined);
    setSection(next);
  });
  function showRegister(next: Detail, from: "on-site" | "registers") {
    setOrigin(from);
    setSection("registers");
    setDetail(next);
  }
  function resume(resumed: DraftLaunch) {
    if (resumed.draft.siteId !== site?.id) chooseSite(resumed.draft.siteId, resumed);
    else {
      setDay(resumed.draft.date);
      showRegister(draftDetail(resumed), "on-site");
    }
  }
  const selectDay = (next: string) => {
    if (next === day) return;
    navigate(() => {
      if (detail?.kind === "attendance" && (detail.draft || detail.recoveredSave)) setDetail({ kind: "attendance" });
      setDay(next);
    });
  };
  const openMetric = (metric: Metric) => navigate(() => {
    const screen = metric.screen;
    if (screen === "reference") showRegister({ kind: "reference", metric }, "registers");
    else if (screen === "records") showRegister({ kind: "records", metric: metric.id, label: metric.name }, "registers");
    else if (screen !== "later") showRegister({ kind: screen }, "registers");
  });
  const machinery = detail?.kind === "diesel" || detail?.kind === "machinery-usage" ? detail : undefined;
  const configuredAttendance = detail?.kind === "records" && detail.fromAttendance;
  const attendance = detail?.kind === "attendance" ? detail : configuredAttendance ? attendanceReturn : undefined;
  const active = detail?.kind === "reference" ? detail.metric.id : detail?.kind === "records" ? detail.metric
    : detail?.kind === "machinery-usage" ? "daily-machinery-usage" : detail?.kind;
  const editing = !!(machinery?.entry?.editing || (detail?.kind === "records" && detail.entry?.editing) || attendanceEditing);

  return <PageHeaderHeight.Provider value={headerHeight}><View style={ui.fill}>
    <View onLayout={event => setHeaderHeight(event.nativeEvent.layout.height)}>
      <SiteHeader site={site} choose={() => {
        setSelectingSite(true);
        siteList.retry();
      }}
        back={detail && !attendanceEditing ? back : undefined} />
    </View>
    <View style={ui.fill}>
      <ScreenLayer hidden={!onSite}>
        {site ? <OnSite drafts={onSite ? <DraftNotices api={api} sites={workspace.sites} store={drafts} open={resume} /> : undefined}
          api={api} site={site} today={workspace.today} day={day} refresh={refreshDaily} selectDay={selectDay} enabled={onSite}
          siteUnavailable={siteUnavailable}
          openAttendance={() => showRegister({ kind: "attendance" }, "on-site")}
          openMachinery={() => showRegister({ kind: "machinery-usage" }, "on-site")}
          openRecord={metric => showRegister({ kind: "records", metric }, "on-site")} />
          : <Page><Title>On site</Title><Notice>No accessible sites. Ask your site administrator for access.</Notice></Page>}
      </ScreenLayer>
      <ScreenLayer hidden={!directory}>
        <RegisterDirectory active={active} groups={groups ?? (site ? undefined : [])} loading={metricGroups.loading}
          error={metricGroups.error} retry={metricGroups.retry} openMetric={openMetric} />
      </ScreenLayer>
      {section === "account" && <Account profile={workspace.profile} role={site?.role} appearance={appearance}
        setAppearance={setAppearance} signOut={() => navigate(signOut)} />}
      {site && attendance && <ScreenLayer hidden={!!configuredAttendance}>
        <Attendance key={day + ":" + (attendance.draft?.key ?? "")} api={api} site={site} today={workspace.today} day={day}
          selectDay={selectDay} onGuard={setGuard} store={drafts} restored={attendance.draft} recoveredSave={attendance.recoveredSave}
          onEditing={setAttendanceEditing} backAction={attendanceBack} onSavedDay={rereadDaily}
          openConfigured={id => {
            setAttendanceReturn(attendance);
            setDetail({ kind: "records", metric: "attendance", fromAttendance: true, label: "Daily Attendance",
              entry: id ? { id, metric: "attendance", editing: false } : undefined });
          }} />
      </ScreenLayer>}
      {site && detail?.kind === "reference" && <ReferenceList key={detail.metric.id} api={api} site={site} metric={detail.metric} today={workspace.today} />}
      {site && detail?.kind === "records" && <Recording key={detail.metric} api={api} site={site} metric={detail.metric} label={detail.label}
        today={workspace.today} day={day} selectDay={selectDay} entry={detail.entry} chooseWorkItem={detail.chooseWorkItem} refresh={detail.refresh}
        onGuard={setGuard} store={drafts} open={entry => setDetail({ ...detail, entry, chooseWorkItem: false })}
        back={back} onSaved={(id, date, metric, another) => {
          setDay(date);
          rereadDaily();
          const chooseWorkItem = another && detail.metric === "work-log";
          setDetail({ ...detail, refresh: (detail.refresh ?? 0) + 1, chooseWorkItem, entry: chooseWorkItem ? undefined : another
            ? { metric, editing: true, afterSave: id, movement: detail.entry?.movement } : { id, metric, editing: false, saved: true } });
        }} />}
      {site && machinery && <Machinery key={machinery.kind} api={api} site={site} register={machinery.kind}
        today={workspace.today} day={day} selectDay={selectDay} entry={machinery.entry} refresh={machinery.refresh} onGuard={setGuard} store={drafts}
        open={entry => setDetail({ ...machinery, entry })} back={back} onSaved={(id, date, another) => {
          setDay(date);
          rereadDaily();
          setDetail({ ...machinery, refresh: (machinery.refresh ?? 0) + 1,
            entry: another ? { editing: true, afterSave: id } : { id, editing: false, justSaved: true } });
        }} />}
    </View>
    {!editing && !keyboard && <SectionTabs active={section} select={selectSection} />}
    {selectingSite && <SitePicker current={site} sites={workspace.sites} close={() => setSelectingSite(false)} {...siteList}
      choose={option => {
        setSelectingSite(false);
        if (option.id !== site?.id) navigate(() => chooseSite(option.id));
      }} />}
  </View></PageHeaderHeight.Provider>;
}

function SiteSelection({ api, startup, siteUnavailable, ...account }: {
  api: MobileApi; startup: Startup; siteUnavailable: () => void;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: (store?: DraftStorage) => void;
}) {
  const [selection, setSelection] = useState<{ siteId?: string; launch?: DraftLaunch }>(() => ({ siteId: startup.site?.id }));
  // The full site list can finish after the selected site's activity is usable.
  const siteList = useResource<Workspace>(api, "/v1/workspace");
  const sites = useMemo(() => siteList.data?.sites ?? startup.sites ?? (startup.site ? [startup.site] : []),
    [siteList.data?.sites, startup.site, startup.sites]);
  const site = sites.find(item => item.id === selection.siteId) ?? sites.find(item => !item.readOnly) ?? sites[0];
  const drafts = useMemo(() => new DraftStorage(api, startup.profile.id), [api, startup.profile.id]);
  useEffect(() => {
    const state = AppState.addEventListener("change", value => { if (value !== "active") drafts.flush(); });
    return () => { state.remove(); drafts.flush(); };
  }, [drafts]);
  useEffect(() => {
    void api.rememberStartupSite(startup.profile.id, site?.id ?? null).catch(() => {});
  }, [api, startup.profile.id, site?.id]);

  // Drop the previous site UI before rendering the next site.
  return <SiteShell key={site?.id ?? "no-site"} api={api} workspace={{ ...startup, sites }} site={site} siteList={siteList}
    drafts={drafts} launch={selection.siteId === site?.id ? selection.launch : undefined}
    chooseSite={(siteId, launch) => setSelection({ siteId, launch })} siteUnavailable={siteUnavailable}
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
  return <View style={ui.fill}>
    <SiteHeader loading />
    <Page>
      <Title>On site</Title>
      {ready?.error ? <>
        <Failure message={ready.error} retry={() => {
          setResult(undefined);
          setAttempt(current => current + 1);
        }} />
        <Button label="Sign out" kind="text" onPress={() => account.signOut()} />
      </> : <Loading label="Loading site activity…" />}
    </Page>
    <SectionTabs active="on-site" disabled />
  </View>;
}

function Root() {
  const systemTheme = useColorScheme();
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [session, setSession] = useState<{ token: string; api: MobileApi } | null>();
  const [savedSite, setSavedSite] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<"restore" | "clear">();
  const currentToken = useRef<string | null>(null);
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

  function signOut(store?: DraftStorage) {
    if (!session) return;
    const { token, api } = session;
    void (async () => {
      try {
        if (store) await store.clear();
        else {
          const profile = await api.draftAccount();
          if (profile) await new DraftStorage(api, profile).clear();
        }
        await api.forgetDraftAccount();
      } catch {
        Alert.alert("Couldn’t clear unfinished entries", "Try signing out again to clear the local copies.");
        return;
      }
      api.resources.clear();
      void api.request("/v1/session", { method: "DELETE" }).catch(() => {});
      expire(token);
    })();
  }

  return <Theme.Provider value={color}><SafeAreaView style={[ui.fill, { backgroundColor: color.background }]}>
    <StatusBar barStyle={mode === "dark" ? "light-content" : "dark-content"} />
    {storageError ? <Failure message={storageError === "restore" ? "Couldn’t open secure storage. Try again."
      : "Couldn’t clear the saved session. Try again."}
      retry={() => {
        setStorageError(undefined);
        void (storageError === "restore" ? restore() : clearSession());
      }} />
      : session === undefined ? <Loading label="Opening ConStat…" />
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
  return <SafeAreaProvider><Root /></SafeAreaProvider>;
}
