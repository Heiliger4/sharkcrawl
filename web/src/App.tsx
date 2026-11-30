import { useCallback, useEffect, useState } from "react";
import { api, AuthStatus } from "./lib/api";
import { match, usePath } from "./lib/router";
import { Providers } from "./ui/kit";
import { SiteLayout } from "./site/Site";
import { Home } from "./site/Home";
import { Developers, Features, HowItWorks, ModelsSite, Pricing } from "./site/Pages";
import { Shell } from "./pages/Shell";
import { Overview } from "./pages/Overview";
import { NewProject } from "./pages/NewProject";
import { ProjectPage } from "./pages/Project";
import { Models } from "./pages/Models";
import { Docs } from "./pages/Docs";
import { Admin } from "./pages/Admin";
import { Guide } from "./pages/Guide";
import { SignIn } from "./pages/SignIn";
import { Account } from "./pages/Account";
import { Usage } from "./pages/Usage";
import { setMe } from "./lib/store";

export function App() {
  const path = usePath();
  const inApp = path.startsWith("/app");
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const check = useCallback(() => {
    api<AuthStatus>("/api/auth/status")
      .then(setAuth)
      .catch(() => setAuth({ setup: false, signed_in: false, user: null, allow_signup: false, env_password: false }));
  }, []);
  useEffect(() => {
    if (inApp && !auth) check();
  }, [inApp, auth, check]);
  useEffect(() => {
    const out = () => setAuth((a) => (a ? { ...a, signed_in: false } : a));
    window.addEventListener("fs-signed-out", out);
    return () => window.removeEventListener("fs-signed-out", out);
  }, []);
  useEffect(() => {
    const titles: Record<string, string> = { "/": "Sharkcrawl · any website, clean JSON", "/features": "Features · Sharkcrawl", "/how-it-works": "How it works · Sharkcrawl", "/developers": "Developers · Sharkcrawl", "/models": "Models · Sharkcrawl", "/pricing": "Pricing · Sharkcrawl" };
    document.title = titles[path] ?? "Sharkcrawl";
  }, [path]);

  let content;
  if (!inApp) content = <SiteLayout path={path}>{sitePage(path)}</SiteLayout>;
  else if (!auth) content = null;
  else if (auth.setup || !auth.signed_in) content = <SignIn status={auth} onDone={check} />;
  else {
    setMe(auth.user);
    content = <Shell path={path} user={auth.user}>{route(path, auth.user?.role === "admin")}</Shell>;
  }
  return <Providers>{content}</Providers>;
}

// The public website: one page per address.
function sitePage(path: string) {
  const pages: Record<string, JSX.Element> = {
    "/features": <Features />,
    "/how-it-works": <HowItWorks />,
    "/developers": <Developers />,
    "/models": <ModelsSite />,
    "/pricing": <Pricing />,
  };
  return pages[path.replace(/\/$/, "")] ?? <Home key="home" />;
}

function route(path: string, admin: boolean) {
  let params: Record<string, string> | null;
  if (path === "/app" || path === "/app/") return <Overview />;
  if (path === "/app/new") return <NewProject />;
  if (path === "/app/models") return <Models />;
  if (path === "/app/docs") return <Docs />;
  if (path === "/app/admin") return admin ? <Admin /> : <Overview />;
  if (path === "/app/account") return <Account />;
  if (path === "/app/usage") return <Usage />;
  if (path === "/app/guide") return <Guide />;
  if ((params = match("/app/p/:id", path))) return <ProjectPage id={params.id} view="table" />;
  if ((params = match("/app/p/:id/sources", path))) return <ProjectPage id={params.id} view="sources" />;
  if ((params = match("/app/p/:id/sources/new", path))) return <ProjectPage id={params.id} view="add-source" />;
  if ((params = match("/app/p/:id/sources/:sid/edit", path))) return <ProjectPage id={params.id} view="edit-source" siteId={params.sid} />;
  if ((params = match("/app/p/:id/fields", path))) return <ProjectPage id={params.id} view="fields" />;
  if ((params = match("/app/p/:id/settings", path))) return <ProjectPage id={params.id} view="settings" />;
  return <Overview />;
}
