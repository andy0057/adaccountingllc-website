import { FIRM } from "@/lib/assistant";

export default function Header({ email, isAdmin }: { email: string; isAdmin: boolean }) {
  return (
    <header className="top">
      <div className="wrap">
        <a href="/"><img src="/logo.png" alt={FIRM.name} /></a>
        <span className="grow" />
        <a className="btn small" href={FIRM.uploadUrl} target="_blank" rel="noopener noreferrer">Upload tax documents</a>
        <a className="btn small" href="/">Books</a>
        {isAdmin && <a className="btn small" href="/admin">Admin</a>}
        {isAdmin && <a className="btn small" href="/admin/returns">Returns</a>}
        <span className="note">{email}</span>
        <form action="/auth/signout" method="post"><button className="btn small">Sign out</button></form>
      </div>
    </header>
  );
}
