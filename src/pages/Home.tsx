export default function Home() {
  return (
    <div className="space-y-10">
      <section className="bg-white rounded-2xl p-8 shadow">
        <div className="flex flex-col md:flex-row items-center gap-6">
          <img src="/assets/images/logo.png" alt="Tiny Steps logo" className="h-20 md:h-24" />
          <div>
            <h1 className="text-3xl md:text-4xl font-semibold">Tiny Steps Learning</h1>
            <p className="mt-2 text-black/70">
              Joyful online learning for ages 3–10: <b>Phonics</b>, <b>Grammar</b>, and <b>Public Speaking</b>.
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <a href="/main/courses" className="inline-block px-4 py-2 rounded-xl bg-black text-white">
                Explore Courses
              </a>
              <a
                href="https://tinystepslearning.com"
                target="_blank"
                rel="noreferrer"
                className="inline-block px-4 py-2 rounded-xl border border-black/20"
              >
                Visit Main Site
              </a>
            </div>
          </div>
        </div>
      </section>

      <section className="grid sm:grid-cols-2 md:grid-cols-3 gap-6">
        <a href="/main/courses/phonics" className="bg-white rounded-2xl p-6 shadow hover:shadow-lg transition">
          <h3 className="text-xl font-semibold mb-2">Phonics</h3>
          <p className="text-sm text-black/70">Letter sounds → blending → rules → confident reading.</p>
        </a>
        <a href="/main/courses/grammar" className="bg-white rounded-2xl p-6 shadow hover:shadow-lg transition">
          <h3 className="text-xl font-semibold mb-2">Grammar</h3>
          <p className="text-sm text-black/70">Parts of speech, sentences, tenses—kid-friendly.</p>
        </a>
        <a href="/main/courses/public-speaking" className="bg-white rounded-2xl p-6 shadow hover:shadow-lg transition">
          <h3 className="text-xl font-semibold mb-2">Public Speaking</h3>
          <p className="text-sm text-black/70">Voice, confidence, and storytelling.</p>
        </a>
      </section>
    </div>
  );
}
