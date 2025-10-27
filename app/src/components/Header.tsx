import { NavLink, Link } from "react-router-dom";
import logo from "/assets/images/logo.png"; // served from app/public/assets/images/logo.png

export default function Header() {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    "px-2 py-1 rounded hover:bg-black/5 " + (isActive ? "bg-black/10 font-medium" : "");

  return (
    <header className="sticky top-0 z-50 bg-white/80 backdrop-blur shadow">
      <div className="max-w-6xl mx-auto flex items-center justify-between p-4">
        <Link to="/" className="flex items-center gap-2">
          <img src={logo} alt="Tiny Steps logo" className="h-8" />
          <span className="text-xl font-bold">Tiny Steps</span>
        </Link>

        <nav className="flex items-center gap-3 text-sm relative">
          <NavLink to="/" className={linkClass}>Home</NavLink>

          {/* Courses dropdown */}
          <div className="group relative">
            <button className="px-2 py-1 rounded hover:bg-black/5">Courses ▾</button>
            <div
              className="invisible opacity-0 group-hover:visible group-hover:opacity-100 transition
                         absolute right-0 mt-2 w-56 bg-white rounded-xl shadow p-2"
            >
              <NavLink to="/main/courses" className={linkClass}>All Courses</NavLink>
              <NavLink to="/main/courses/phonics" className={linkClass}>Phonics</NavLink>
              <NavLink to="/main/courses/grammar" className={linkClass}>Grammar</NavLink>
              <NavLink to="/main/courses/public-speaking" className={linkClass}>Public Speaking</NavLink>
            </div>
          </div>
        </nav>
      </div>
    </header>
  );
}
