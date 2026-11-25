import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from "react";
import {
  Alert, BackHandler, Pressable, StatusBar, Text, TextInput, View, useColorScheme,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { EntryLink, MachineryRegister, Metric, Site, Workspace } from "./shared/contracts";
import { Attendance } from "./src/attendance";
import { errorMessage, local, MobileApi, useResource } from "./src/client";
import { Machinery, type MachineryEntry } from "./src/machinery";
import { OnSite, Records, ReferenceList } from "./src/operations";
import { Recording } from "./src/recording";
import { Button, Card, Copy, Failure, Loading, Page, palettes, Sheet, Theme, Title, ui, useTheme } from "./src/ui";

type Appearance = "system" | "light" | "dark";
const sessionKey = "constat-field.session";
const themeKey = "constat-field.appearance";
const sections = ["On site", "Records", "Account"] as const;
type Section = (typeof sections)[number];
type Detail = { kind: "attendance" } | { kind: "reference"; metric: Metric } |
  { kind: MachineryRegister; entry?: MachineryEntry } |
  { kind: "records"; metric: string; entry?: EntryLink; fromAttendance?: boolean };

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
    <Title>ConStat</Title>
    <Copy tone="muted">Sign in with your ConStat account.</Copy>
    <Card>
      <Text style={[ui.label, { color: color.text }]}>Email address</Text>
      <TextInput accessibilityLabel="Email address" value={email} onChangeText={setEmail} keyboardType="email-address"
        autoCapitalize="none" autoCorrect={false} autoComplete="email" editable={!busy}
        returnKeyType="next" onSubmitEditing={() => passwordInput.current?.focus()} style={inputStyle} />
      <Text style={[ui.label, { color: color.text }]}>Password</Text>
      <TextInput ref={passwordInput} accessibilityLabel="Password" value={password} onChangeText={setPassword}
        secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" editable={!busy}
        returnKeyType="go" onSubmitEditing={() => void signIn()} style={inputStyle} />
      {!!error && <View accessibilityLiveRegion="polite"><Copy tone="error">{error}</Copy></View>}
      <Button label={busy ? "Signing in…" : "Sign in"} kind="primary" onPress={() => void signIn()} disabled={busy} />
    </Card>
  </Page>;
}

function Account({ profile, appearance, setAppearance, signOut }: {
  profile: Workspace["profile"]; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  return <Page>
    <Title>Account</Title>
    <Card>
      <Title small>{profile.name}</Title>
      {profile.email !== profile.name && <Copy tone="muted">{profile.email}</Copy>}
    </Card>
    <Card>
      <Title small>Appearance</Title>
      <View style={ui.wrap}>{(["system", "light", "dark"] as const).map(mode =>
        <Button key={mode} label={mode[0].toUpperCase() + mode.slice(1)} selected={appearance === mode}
          onPress={() => setAppearance(mode)} />)}</View>
    </Card>
    <Card>
      <Title small>Help</Title>
      <Copy>Ask your site administrator if you can’t see a site or tracking area. For attendance corrections outside your editing window, contact your Super Admin.</Copy>
    </Card>
    <Button label="Sign out" onPress={signOut} />
  </Page>;
}

function SiteShell({ api, workspace, site, chooseSite, appearance, setAppearance, signOut }: {
  api: MobileApi; workspace: Workspace; site?: Site; chooseSite: (siteId: string) => void;
  appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const color = useTheme();
  const [section, setSection] = useState<Section>("On site");
  const [detail, setDetail] = useState<Detail | null>(null);
  const [day, setDay] = useState(workspace.today);
  const [selectingSite, setSelectingSite] = useState(false);
  const guard = useRef({ dirty: false, busy: false });
  const setGuard = useCallback((dirty: boolean, busy: boolean) => { guard.current = { dirty, busy }; }, []);

  const navigate = useCallback((action: () => void) => {
    if (guard.current.busy) return;
    if (!guard.current.dirty) {
      action();
      return;
    }
    Alert.alert("Discard changes?", "Your unsaved changes will be cleared.", [
      { text: "Keep editing", style: "cancel" },
      { text: "Discard", style: "destructive", onPress: action },
    ]);
  }, []);

  const back = useCallback(() => navigate(() => setDetail(current => {
    if (current?.kind === "records") {
      if (current.entry) return { ...current, entry: current.entry.editing && current.entry.id ?
        { ...current.entry, editing: false } : undefined };
      if (current.fromAttendance) return { kind: "attendance" };
    }
    if ((current?.kind === "diesel" || current?.kind === "machinery-usage") && current.entry) {
      return { kind: current.kind, entry: current.entry.editing && current.entry.id
        ? { id: current.entry.id, editing: false } : undefined };
    }
    return null;
  })), [navigate]);
  useEffect(() => {
    const listener = BackHandler.addEventListener("hardwareBackPress", () => {
      if (detail) { back(); return true; }
      if (section !== "On site") { setSection("On site"); return true; }
      return false;
    });
    return () => listener.remove();
  }, [back, detail, section]);

  const selectDay = (next: string) => { if (next !== day) navigate(() => setDay(next)); };
  function selectSection(next: Section) {
    if (next === section && !detail) return;
    navigate(() => { setDetail(null); setSection(next); });
  }
  const machineryDetail = detail?.kind === "diesel" || detail?.kind === "machinery-usage" ? detail : undefined;

  return <View style={ui.fill}>
    <View style={[ui.between, { paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1,
      borderBottomColor: color.line, backgroundColor: color.surface }]}>
      {detail && <Button label="‹" accessibilityLabel={machineryDetail?.entry || detail.kind === "records" ? "Back" : "Back to " + section} onPress={back} />}
      <Pressable accessibilityRole="button" accessibilityLabel={"Choose site, " + (site?.name ?? "no site assigned")}
        disabled={!site} onPress={() => setSelectingSite(true)} style={({ pressed }) => [ui.between, {
          flex: 1, minHeight: 44, paddingHorizontal: 6, opacity: pressed ? 0.65 : 1,
        }]}>
        <Text numberOfLines={2} style={[ui.label, { color: color.text, flex: 1 }]}>{site?.name ?? "No site assigned"}</Text>
        {site && <Copy tone="muted">⌄</Copy>}
      </Pressable>
    </View>
    {section === "Account" ? <Account profile={workspace.profile} appearance={appearance}
      setAppearance={setAppearance} signOut={() => navigate(signOut)} />
      : !site ? <Page><Title>{section}</Title><Card><Copy tone="muted">No accessible sites. Ask your site administrator for access.</Copy></Card></Page>
      : detail?.kind === "attendance" ? <Attendance key={day} api={api} site={site} today={workspace.today} day={day}
        selectDay={selectDay} onGuard={setGuard}
        openConfigured={id => setDetail({ kind: "records", metric: "attendance", fromAttendance: true,
          entry: id ? { id, metric: "attendance", editing: false } : undefined })} />
      : detail?.kind === "reference" ? <ReferenceList api={api} site={site} metric={detail.metric} />
      : detail?.kind === "records" ? <Recording key={detail.metric} api={api} site={site} metric={detail.metric}
        today={workspace.today} day={day} selectDay={selectDay} entry={detail.entry}
        onGuard={setGuard} open={entry => setDetail({ ...detail, entry })} back={back} onSaved={(id, date, metric) => {
          setDay(date);
          setDetail({ ...detail, entry: { id, metric, editing: false, saved: true } });
        }} />
      : machineryDetail ? <Machinery key={machineryDetail.kind} api={api} site={site} register={machineryDetail.kind}
        today={workspace.today} day={day} selectDay={selectDay} entry={machineryDetail.entry} onGuard={setGuard}
        open={entry => setDetail({ kind: machineryDetail.kind, entry })} back={back} onSaved={(id, date) => {
          setDay(date);
          setDetail({ kind: machineryDetail.kind, entry: { id, editing: false, justSaved: true } });
        }} />
      : section === "On site" ? <OnSite api={api} site={site} today={workspace.today} day={day}
        selectDay={selectDay} openAttendance={() => setDetail({ kind: "attendance" })}
        openMachinery={() => setDetail({ kind: "machinery-usage" })}
        openRecord={metric => setDetail({ kind: "records", metric })} />
      : <Records api={api} site={site} open={metric => {
        const screen = metric.screen;
        if (screen === "reference") setDetail({ kind: screen, metric });
        else if (screen === "records") setDetail({ kind: screen, metric: metric.id });
        else if (screen !== "later") setDetail({ kind: screen });
      }} />}
    <View accessibilityRole="tablist" style={{ flexDirection: "row", borderTopWidth: 1, borderTopColor: color.line,
      backgroundColor: color.surface }}>
      {sections.map(tab => {
        const selected = tab === section;
        return <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected }} onPress={() => selectSection(tab)}
          style={({ pressed }) => [{ flex: 1, minHeight: 50, alignItems: "center", justifyContent: "center",
            borderTopWidth: 2, borderTopColor: selected ? color.text : "transparent", opacity: pressed ? 0.7 : 1 }]}>
          <Text style={[ui.label, { color: selected ? color.text : color.muted }]}>{tab}</Text>
        </Pressable>;
      })}
    </View>
    {selectingSite && <Sheet title="Choose site" close={() => setSelectingSite(false)}>
      {workspace.sites.map(option => <Button key={option.id} label={option.name + (option.readOnly ? " · Read-only" : "")}
        selected={site?.id === option.id} onPress={() => {
          setSelectingSite(false);
          if (option.id !== site?.id) navigate(() => chooseSite(option.id));
        }} />)}
    </Sheet>}
  </View>;
}

function SiteSelection({ api, workspace, ...account }: {
  api: MobileApi; workspace: Workspace; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const preference = "constat-field.site." + workspace.profile.id;
  const [selection, setSelection] = useState<{ siteId: string | null }>();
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
  // The key drops all records, date navigation and drafts before the new site renders.
  return <SiteShell key={site?.id ?? "no-site"} api={api} workspace={workspace} site={site}
    chooseSite={siteId => setSelection({ siteId })} {...account} />;
}

function SignedIn({ api, ...account }: {
  api: MobileApi; appearance: Appearance; setAppearance: (value: Appearance) => void; signOut: () => void;
}) {
  const workspace = useResource<Workspace>(api, "/v1/workspace");
  if (workspace.loading) return <Loading label="Loading your sites…" />;
  if (!workspace.data) return <View style={ui.fill}>
    <Failure message={workspace.error ?? "Could not open your account."} retry={workspace.retry} />
    <Button label="Sign out" kind="text" onPress={account.signOut} />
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

  function signOut() {
    if (!token || !api) return;
    void api.request("/v1/session", { method: "DELETE" }).catch(() => {});
    expire(token);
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
