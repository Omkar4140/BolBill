import { LANGUAGES, getStrings } from '../i18n.js';

export default function LanguageScreen({ lang, onSelectLanguage }) {
  const t = getStrings(lang);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950 flex flex-col justify-center px-4 py-8">
      <div className="w-full max-w-md mx-auto space-y-6">
        <header className="text-center space-y-2">
          <div className="inline-flex items-center justify-center w-20 h-20 rounded-2xl bg-amber-400 text-slate-950 text-4xl font-black border-2 border-slate-950 shadow-sm">
            🛒
          </div>
          <h1 className="text-4xl font-black tracking-tight text-slate-950">
            {t.appName}
          </h1>
          <p className="text-[22px] font-semibold text-slate-800">
            {t.languageScreen.title}
          </p>
          <p className="text-[20px] text-slate-700">
            {t.languageScreen.subtitle}
          </p>
        </header>

        <div className="space-y-4">
          {LANGUAGES.map((item) => {
            const isSelected = lang === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectLanguage(item.id)}
                className={`w-full min-h-[76px] px-6 py-4 rounded-2xl border-3 flex items-center justify-between text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-950 text-white border-slate-950'
                    : 'bg-white text-slate-950 border-slate-900 hover:bg-amber-50'
                }`}
              >
                <span className="text-2xl font-extrabold">{item.label}</span>
                <span
                  className={`text-[20px] font-semibold ${
                    isSelected ? 'text-amber-300' : 'text-slate-700'
                  }`}
                >
                  {item.sublabel} →
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </main>
  );
}
