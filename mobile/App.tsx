import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert, AppState, BackHandler, Dimensions, Keyboard, Platform, StatusBar, TextInput, View, useColorScheme,
} from "react-native";
import { ChevronLeft } from "lucide-react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { MachineryRegister, Metric, MetricGroup, Site, Workspace } from "./shared/contracts";
import { Attendance } from "./src/attendance";
import { errorMessage, local, MobileApi, useResource } from "./src/client";
import type { FormGuard } from "./src/draft";
import type { AttendanceDraft, EntryDraft } from "./src/draft-model";
import { DraftNotices, type DraftLaunch } from "./src/draft-notices";
import { DraftStorage } from "./src/draft-storage";
import { Machinery, type MachineryEntry } from "./src/machinery";
import { Brand } from "./src/brand";
import { NavigationDrawer, SiteHeader, type AccountPanel } from "./src/navigation";
import { OnSite } from "./src/operations";
import { ReferenceList } from "./src/reference-register";
import { Recording, type RecordingEntry } from "./src/recording";
import { Button, Card, Copy, Failure, FieldLabel, Loading, Page, palettes, Sheet, Theme, Title, ui, useTheme } from "./src/ui";

type Appearance = "system" | "light" | "dark";
const sessionKey = "constat-field.session";
const themeKey = "constat-field.appearance";
type Detail = { kind: "account"; panel: AccountPanel } | { kind: "attendance"; draft?: AttendanceDraft; recoveredSave?: boolean } | { kind: "reference"; metric: Metric } |
  { kind: MachineryRegister; entry?: MachineryEntry } |
  { kind: "records"; metric: string; entry?: RecordingEntry; fromAttendance?: boolean; chooseWorkItem?: boolean };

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

  return <Page contentContainerStyle={{ justifyContent: "center", width: "100%", maxWidth: 480, alignSelf: "center" }}>
    <Brand drawer />
    <Copy tone="muted">Sign in with your ConStat account.</Copy>
    <Card>
      <FieldLabel>Email address</FieldLabel>
      <TextInput testID="login-email" accessibilityLabel="Email address" value={email} onChangeText={setEmail} keyboardType="email-address"
        autoCapitalize="none" autoCorrect={false} autoComplete="email" editable={!busy}
        returnKeyType="next" onSubmitEditing={() => passwordInput.current?.focus()} style={inputStyle} />
      <FieldLabel>Password</FieldLabel>
      <TextInput ref={passwordInput} testID="login-password" accessibilityLabel="Password" value={password} onChangeText={setPassword}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" editable={!busy}
        returnKeyType="go" onSubmitEditing={() => void signIn()} style={inputStyle} />
      {!!error && <View accessibilityLiveRegion="polite"><Copy tone="error">{error}</Copy></View>}
      <Button testID="login-submit" label={busy ? "Signing in…" : "Sign in"} kind="primary" onPress={() => void signIn()} disabled={busy} />
    </Card>
  </Page>;
}

function Account({ profile, appearance, setAppearance, signOut, panel }: {
  profile: Workspace["profile"]; panel: AccountPanel; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  return <Page>
    <Title>{panel === "appearance" ? "Appearance" : panel === "help" ? "Help" : "Account"}</Title>
    {panel === "account" && <Card>
      <Title small>{profile.name}</Title>
      {profile.email !== profile.name && <Copy tone="muted">{profile.email}</Copy>}
    </Card>}
    {panel !== "help" && <Card>
      {panel === "account" && <Title small>Appearance</Title>}
      <View style={ui.wrap}>{(["system", "light", "dark"] as const).map(mode =>
        <Button key={mode} testID={"appearance-" + mode} label={mode[0].toUpperCase() + mode.slice(1)} selected={appearance === mode}
          onPress={() => setAppearance(mode)} />)}</View>
    </Card>}
    {panel !== "appearance" && <Card>
      {panel === "account" && <Title small>Help</Title>}
      <Copy>Ask your site administrator if you can’t see a site or tracking area. For attendance corrections outside your editing window, contact your Super Admin.</Copy>
    </Card>}
    {panel === "account" && <Button testID="account-sign-out" label="Sign out" onPress={signOut} />}
  </Page>;
}

function draftDetail({ draft, saved }: DraftLaunch): Detail {
  if (draft.kind === "attendance") return { kind: "attendance", draft: saved ? undefined : draft, recoveredSave: saved };
  const entry = { id: saved || draft.revision ? draft.id : undefined, editing: !saved, draft: saved ? undefined : draft };
  if (draft.kind === "records") return { kind: "records", metric: draft.register, fromAttendance: draft.register === "attendance",
    entry: { ...entry, metric: draft.metric, saved } };
  return { kind: draft.kind, entry: { ...entry, justSaved: saved } };
}

function SiteShell({ api, workspace, site, chooseSite, appearance, setAppearance, signOut, drafts, launch }: {
  api: MobileApi; workspace: Workspace; site?: Site; chooseSite: (siteId: string, launch?: DraftLaunch) => void;
  drafts: DraftStorage; launch?: DraftLaunch;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const color = useTheme();
  const [drawer, setDrawer] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(() => launch ? draftDetail(launch) : null);
  const [day, setDay] = useState(launch?.draft.date ?? workspace.today);
  const [selectingSite, setSelectingSite] = useState(false);
  const [limitedFormSpace, setLimitedFormSpace] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", event => {
      setLimitedFormSpace(Dimensions.get("screen").height - event.endCoordinates.height < 460);
    });
    const hide = Keyboard.addListener(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => setLimitedFormSpace(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  const metricGroups = useResource<MetricGroup[]>(api, site ? api.sitePath(site.id, "metrics") : null);
  const groups = useMemo(() => {
    // The website combines both employee categories into a single register. The
    // server still checks the view grant for each category separately.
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

  const back = useCallback(() => navigate(() => {
    if (detail?.kind === "records" || detail?.kind === "diesel" || detail?.kind === "machinery-usage") {
      const draft = detail.entry?.draft;
      if (draft?.revision) setDay(draft.baseDate);
      if (detail.kind === "records" && detail.entry) {
        const { id, metric, editing } = detail.entry;
        setDetail({ ...detail, entry: editing && id ? { id, metric, editing: false } : undefined });
        return;
      }
      if (detail.kind === "records" && detail.fromAttendance) {
        setDetail({ kind: "attendance" });
        return;
      }
      if (detail.kind !== "records" && detail.entry) {
        const { id, editing } = detail.entry;
        setDetail({ kind: detail.kind, entry: editing && id ? { id, editing: false } : undefined });
        return;
      }
    }
    if (detail?.kind === "account" && detail.panel !== "account") setDetail({ kind: "account", panel: "account" });
    else setDetail(null);
  }), [detail, navigate]);
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (drawer) { Keyboard.dismiss(); setDrawer(false); return true; }
      if (detail) { back(); return true; }
      return false;
    });
    return () => listener.remove();
  }, [back, detail, drawer]);

  function resume(launch: DraftLaunch) {
    if (launch.draft.siteId !== site?.id) chooseSite(launch.draft.siteId, launch);
    else {
      setDay(launch.draft.date);
      setDetail(draftDetail(launch));
    }
  }

  const selectDay = (next: string) => {
    if (next === day) return;
    navigate(() => {
      if (detail?.kind === "attendance" && (detail.draft || detail.recoveredSave)) setDetail({ kind: "attendance" });
      setDay(next);
    });
  };
  const openHome = () => navigate(() => setDetail(null));
  const openAccount = (panel: AccountPanel) => navigate(() => setDetail({ kind: "account", panel }));
  const openMetric = (metric: Metric) => navigate(() => {
    const screen = metric.screen;
    if (screen === "reference") setDetail({ kind: "reference", metric });
    else if (screen === "records") setDetail({ kind: "records", metric: metric.id });
    else if (screen !== "later") setDetail({ kind: screen });
  });
  const machineryDetail = detail?.kind === "diesel" || detail?.kind === "machinery-usage" ? detail : undefined;
  const active = detail?.kind === "reference" ? detail.metric.id
    : detail?.kind === "records" ? detail.metric
    : detail?.kind === "machinery-usage" ? "daily-machinery-usage" : detail?.kind ?? "on-site";
  const showingEntry = !!(machineryDetail?.entry || detail?.kind === "records" && (detail.entry || detail.fromAttendance));
  const editingEntry = machineryDetail?.entry?.editing || detail?.kind === "records" && detail.entry?.editing;
  const backLabel = detail?.kind === "account" && detail.panel !== "account" ? "Account" : showingEntry ? "Back" : null;

  return <View style={ui.fill}>
    <View style={ui.fill} aria-hidden={drawer} accessibilityElementsHidden={drawer}
      importantForAccessibility={drawer ? "no-hide-descendants" : "auto"} pointerEvents={drawer ? "none" : "auto"}>
      <SiteHeader site={site} compactContext={!!editingEntry && limitedFormSpace} openDrawer={() => { Keyboard.dismiss(); setDrawer(true); }}
        openProject={() => setSelectingSite(true)} openAccount={openAccount} />
      {backLabel && <View style={{ paddingHorizontal: 16, alignItems: "flex-start", backgroundColor: color.background }}>
        <Button testID="detail-back" label={backLabel} icon={ChevronLeft} kind="text" leading subdued onPress={back} />
      </View>}
      {detail?.kind === "account" ? <Account profile={workspace.profile} appearance={appearance} panel={detail.panel}
        setAppearance={setAppearance} signOut={() => navigate(signOut)} />
        : !site ? <Page pale><Title>On site</Title><Card><Copy tone="muted">No accessible sites. Ask your site administrator for access.</Copy></Card></Page>
        : detail?.kind === "attendance" ? <Attendance key={day + ":" + (detail.draft?.key ?? "")} api={api} site={site} today={workspace.today} day={day}
          selectDay={selectDay} onGuard={setGuard} store={drafts} restored={detail.draft} recoveredSave={detail.recoveredSave}
          openConfigured={id => setDetail({ kind: "records", metric: "attendance", fromAttendance: true,
            entry: id ? { id, metric: "attendance", editing: false } : undefined })} />
        : detail?.kind === "reference" ? <ReferenceList key={detail.metric.id} api={api} site={site} metric={detail.metric} today={workspace.today} />
        : detail?.kind === "records" ? <Recording key={detail.metric} api={api} site={site} metric={detail.metric}
          today={workspace.today} day={day} selectDay={selectDay} entry={detail.entry} chooseWorkItem={detail.chooseWorkItem}
          onGuard={setGuard} store={drafts} open={entry => setDetail({ ...detail, entry, chooseWorkItem: false })} back={back} onSaved={(id, date, metric, another) => {
            setDay(date);
            const chooseWorkItem = another && detail.metric === "work-log";
            setDetail({ ...detail, chooseWorkItem, entry: chooseWorkItem ? undefined : another
              ? { metric, editing: true, afterSave: id } : { id, metric, editing: false, saved: true } });
          }} />
        : machineryDetail ? <Machinery key={machineryDetail.kind} api={api} site={site} register={machineryDetail.kind}
          today={workspace.today} day={day} selectDay={selectDay} entry={machineryDetail.entry} onGuard={setGuard} store={drafts}
          open={entry => setDetail({ kind: machineryDetail.kind, entry })} back={back} onSaved={(id, date, another) => {
            setDay(date);
            setDetail({ kind: machineryDetail.kind, entry: another ? { editing: true, afterSave: id } : { id, editing: false, justSaved: true } });
          }} />
        : <OnSite drafts={<DraftNotices api={api} sites={workspace.sites} store={drafts} open={resume} />} api={api} site={site} today={workspace.today} day={day}
          selectDay={selectDay} openAttendance={() => setDetail({ kind: "attendance" })}
          openMachinery={() => setDetail({ kind: "machinery-usage" })}
          openRecord={metric => setDetail({ kind: "records", metric })} />}
    </View>
    {drawer && <NavigationDrawer active={active} groups={groups ?? (site ? undefined : [])} loading={metricGroups.loading}
      error={metricGroups.error} retry={metricGroups.retry} close={() => setDrawer(false)}
      home={openHome} openMetric={openMetric} openAccount={openAccount} />}
    {selectingSite && <Sheet title="Current project" close={() => setSelectingSite(false)}>
      {workspace.sites.map(option => <Button key={option.id} testID={"site-option-" + option.id} label={option.name + (option.readOnly ? " · Read-only" : "")}
        selected={site?.id === option.id} onPress={() => {
          setSelectingSite(false);
          if (option.id !== site?.id) navigate(() => chooseSite(option.id));
        }} />)}
    </Sheet>}
  </View>;
}

function SiteSelection({ api, workspace, ...account }: {
  api: MobileApi; workspace: Workspace; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: (store?: DraftStorage) => void;
}) {
  const preference = "constat-field.site." + workspace.profile.id;
  const [selection, setSelection] = useState<{ siteId: string | null; launch?: DraftLaunch }>();
  const drafts = useMemo(() => new DraftStorage(api, workspace.profile.id), [api, workspace.profile.id]);
  useEffect(() => {
    const state = AppState.addEventListener("change", value => { if (value !== "active") drafts.flush(); });
    return () => { state.remove(); drafts.flush(); };
  }, [drafts]);
  useEffect(() => {
    let mounted = true;
    void local.get(preference).catch(() => null).then(siteId => { if (mounted) setSelection({ siteId }); });
    return () => { mounted = false; };
  }, [preference]);

  const site = workspace.sites.find(item => item.id === selection?.siteId) ??
    workspace.sites.find(item => !item.readOnly) ?? workspace.sites[0];
  useEffect(() => {
    if (selection && site) void local.set(preference, site.id).catch(() => {});
  }, [preference, selection, site]);

  if (!selection) return <Loading label="Opening your site…" />;
  // Drop the previous site UI before rendering the next site.
  return <SiteShell key={site?.id ?? "no-site"} api={api} workspace={workspace} site={site}
    drafts={drafts} launch={selection.launch} chooseSite={(siteId, launch) => setSelection({ siteId, launch })}
    {...account} signOut={() => account.signOut(drafts)} />;
}

function SignedIn({ api, ...account }: {
  api: MobileApi; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: (store?: DraftStorage) => void;
}) {
  const workspace = useResource<Workspace>(api, "/v1/workspace");
  if (workspace.loading) return <Loading label="Loading your sites…" />;
  if (!workspace.data) return <View style={ui.fill}>
    <Failure message={workspace.error ?? "Could not open your account."} retry={workspace.retry} />
    <Button label="Sign out" kind="text" onPress={() => account.signOut()} />
  </View>;
  return <SiteSelection api={api} key={workspace.data.profile.id} workspace={workspace.data} {...account} />;
}

function Root() {
  const systemTheme = useColorScheme();
  const [appearance, setAppearance] = useState<Appearance>("system");
  const [token, setToken] = useState<string | null>();
  const [storageError, setStorageError] = useState<"restore" | "clear">();
  const currentToken = useRef<string | null>(null);
  const mode = appearance === "system" ? (systemTheme === "dark" ? "dark" : "light") : appearance;
  const color = palettes[mode];
  const restore = useCallback(async () => {
    setStorageError(undefined);
    try {
      const [savedToken, savedAppearance] = await Promise.all([local.get(sessionKey), local.get(themeKey)]);
      if (savedAppearance === "dark" || savedAppearance === "light") setAppearance(savedAppearance);
      currentToken.current = savedToken;
      setToken(savedToken);
    } catch {
      setStorageError("restore");
    }
  }, []);
  useEffect(() => { void restore(); }, [restore]);

  const clearSession = useCallback(async () => {
    setToken(undefined);
    setStorageError(undefined);
    try {
      await local.remove(sessionKey);
      setToken(null);
    } catch {
      setStorageError("clear");
    }
  }, []);
  const expire = useCallback((expiredToken: string) => {
    if (currentToken.current !== expiredToken) return;
    currentToken.current = null;
    void clearSession();
  }, [clearSession]);
  const api = useMemo(() => token ? new MobileApi(token, expire) : null, [expire, token]);

  function signOut(store?: DraftStorage) {
    if (!token || !api) return;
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
      void api.request("/v1/session", { method: "DELETE" }).catch(() => {});
      expire(token);
    })();
  }

  return <Theme.Provider value={color}><SafeAreaView style={[ui.fill, { backgroundColor: color.background }]}>
    <StatusBar barStyle={mode === "dark" ? "light-content" : "dark-content"} />
    {storageError ? <Failure message={storageError === "restore" ? "Couldn’t open secure storage. Try again."
      : "Couldn’t clear the saved session. Try again."}
      retry={() => void (storageError === "restore" ? restore() : clearSession())} />
      : token === undefined ? <Loading label="Opening ConStat…" />
      : api ? <SignedIn api={api} appearance={appearance} signOut={signOut} setAppearance={value => {
        setAppearance(value);
        void local.set(themeKey, value).catch(() => {});
      }} /> : <SignIn accept={async next => {
        try {
          await local.set(sessionKey, next);
        } catch {
          void new MobileApi(next).request("/v1/session", { method: "DELETE" }).catch(() => {});
          throw new Error("Couldn’t store your session securely. Try again.");
        }
        currentToken.current = next;
        setToken(next);
      }} />}
  </SafeAreaView></Theme.Provider>;
}

export default function App() {
  return <SafeAreaProvider><Root /></SafeAreaProvider>;
}
