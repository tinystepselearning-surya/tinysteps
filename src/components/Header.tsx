<nav className="flex items-center gap-3 text-sm">
  <NavLink to="/" className={({isActive}) =>
    "px-2 py-1 rounded hover:bg-black/5 " + (isActive ? "bg-black/10 font-medium" : "")
  }>
    Home
  </NavLink>
</nav>
