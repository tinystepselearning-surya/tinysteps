import { ReactNode } from 'react';
import Header from './components/Header';

export default function App({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-[var(--ts-sky)] to-[var(--ts-mint)]">
      <Header />
      <main className="max-w-6xl mx-auto p-6">{children}</main>
      <footer className="text-center text-xs text-black/60 p-6">© Tiny Steps Learning 2025</footer>
    </div>
  );
}
