import { useLayoutEffect, useRef, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate, useNavigationType } from "react-router";
import { useApp } from "./context";
import { Icon, type IconName } from "./ui";

function Tab({ to, icon, children }: { to: string; icon: IconName; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      end={to === "/"}
      className={({ isActive }) =>
        `flex min-h-14 flex-1 flex-col items-center justify-center rounded-xl text-xs md:flex-none md:flex-row md:justify-start md:gap-3 md:px-4 md:text-base ${isActive ? "font-bold text-accent md:bg-tint" : "text-sub"}`
      }
    >
      <Icon name={icon} />
      {children}
    </NavLink>
  );
}

export function Shell() {
  const { offlineSince, isDemo, readOnly, setShot, notify } = useApp();
  const camera = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const navigationType = useNavigationType();

  // 別の画面へ進んだら上から見せる。「戻る」のときはブラウザに任せる
  useLayoutEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigationType]);

  const shoot = () => {
    if (readOnly) return notify("今は見るだけです。つながってから登録してください", true);
    // 場所の画面から撮るときは、その場所を選んだ状態にする
    const place = /^\/place\/([^/]+)/.exec(pathname)?.[1];
    if (pathname !== "/register") void navigate("/register", { state: { placeId: place } });
    camera.current?.click();
  };

  return (
    <div className="mx-auto min-h-dvh max-w-5xl md:flex">
      <nav
        aria-label="メニュー"
        className="fixed inset-x-0 bottom-0 z-10 flex print:hidden items-center gap-1 border-t border-line bg-page px-2 pb-[env(safe-area-inset-bottom)] md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:flex-col md:items-stretch md:border-t-0 md:border-r md:p-4"
      >
        <Tab to="/" icon="home">
          ホーム
        </Tab>
        <Tab to="/map" icon="map">
          家マップ
        </Tab>
        <button onClick={shoot} className="btn btn-main shrink-0 flex-col gap-0 px-5 py-1.5 text-xs md:my-3 md:flex-row md:gap-2 md:text-base">
          <Icon name="camera" />
          撮影
        </button>
        <Tab to="/items" icon="box">
          持ち物
        </Tab>
        <Tab to="/settings" icon="more">
          その他
        </Tab>
      </nav>
      <main className="mx-auto w-full max-w-2xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-8 md:pt-8 print:max-w-none print:p-0">
        {offlineSince && (
          <p role="status" className="mb-4 print:hidden rounded-xl bg-soft p-3 text-sm">
            通信できないため、
            {offlineSince.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "numeric", minute: "2-digit" })}
            時点の内容を表示しています。見ることと探すことはできます。
          </p>
        )}
        {isDemo && (
          <p className="mb-4 print:hidden rounded-xl bg-soft p-3 text-sm">お試しモード：データはこのブラウザの中だけに保存されます。</p>
        )}
        <Outlet />
      </main>
      <input
        ref={camera}
        data-testid="camera"
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) setShot(file);
        }}
      />
    </div>
  );
}
