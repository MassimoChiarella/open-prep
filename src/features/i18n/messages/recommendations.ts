import type { PartialMessageCatalog } from "@/features/i18n/i18n";

type Translations = readonly [string, string, string, string, string, string, string, string, string];

const keys: Record<string, Translations> = {
  "high": [
    "alta",
    "élevée",
    "hoch",
    "alta",
    "高",
    "高",
    "高",
    "عالية",
    "उच्च"
  ],
  "medium": [
    "media",
    "moyenne",
    "mittel",
    "média",
    "中",
    "中",
    "中",
    "متوسطة",
    "मध्यम"
  ],
  "low": [
    "baja",
    "faible",
    "niedrig",
    "baixa",
    "低",
    "低",
    "低",
    "منخفضة",
    "कम"
  ],
  "Accuracy signal": [
    "Precisión",
    "Précision",
    "Genauigkeit",
    "Precisão",
    "正确率",
    "正確率",
    "正答率",
    "الدقة",
    "सटीकता"
  ],
  "Pace signal": [
    "Ritmo",
    "Rythme",
    "Tempo",
    "Ritmo",
    "答题速度",
    "答題速度",
    "解答ペース",
    "السرعة",
    "गति"
  ],
  "Error signal": [
    "Errores",
    "Erreurs",
    "Fehler",
    "Erros",
    "错误",
    "錯誤",
    "誤答の傾向",
    "الأخطاء",
    "गलतियाँ"
  ],
  "Skill signal": [
    "Habilidad",
    "Compétence",
    "Fertigkeit",
    "Habilidade",
    "技能",
    "技能",
    "スキル",
    "المهارة",
    "कौशल"
  ],
  "Activity signal": [
    "Actividad",
    "Activité",
    "Aktivität",
    "Atividade",
    "练习记录",
    "練習紀錄",
    "練習履歴",
    "النشاط",
    "गतिविधि"
  ],
  "Rebuild {category} accuracy": [
    "Mejora tu precisión en {category}",
    "Améliorer la précision en {category}",
    "Genauigkeit bei „{category}“ verbessern",
    "Melhore sua precisão em {category}",
    "提高「{category}」正确率",
    "提高「{category}」正確率",
    "「{category}」の正答率を高める",
    "حسّن دقتك في {category}",
    "{category} में सटीकता बढ़ाएँ"
  ],
  "{category} accuracy is {accuracy} over {count} questions.": [
    "En {category}, tu precisión fue del {accuracy} en {count} preguntas.",
    "En {category}, votre précision est de {accuracy} sur {count} questions.",
    "Bei „{category}“ lag die Genauigkeit über {count} Fragen bei {accuracy}.",
    "Em {category}, sua precisão foi de {accuracy} em {count} questões.",
    "「{category}」共 {count} 题，正确率为 {accuracy}。",
    "「{category}」共 {count} 題，正確率為 {accuracy}。",
    "「{category}」の {count} 問で正答率は {accuracy} でした。",
    "بلغت دقتك في {category} نسبة {accuracy} من أصل {count} سؤالًا.",
    "{category} के {count} प्रश्नों में आपकी सटीकता {accuracy} रही।"
  ],
  "{accuracy} over {count} questions": [
    "{accuracy} en {count} preguntas",
    "{accuracy} sur {count} questions",
    "{accuracy} bei {count} Fragen",
    "{accuracy} em {count} questões",
    "共 {count} 题，答对 {accuracy}",
    "共 {count} 題，答對 {accuracy}",
    "{count} 問で {accuracy}",
    "{accuracy} من أصل {count} سؤالًا",
    "{count} प्रश्नों में {accuracy}"
  ],
  "Speed up {category}": [
    "Gana rapidez en {category}",
    "Gagner en rapidité en {category}",
    "Tempo bei „{category}“ erhöhen",
    "Ganhe velocidade em {category}",
    "加快「{category}」答题速度",
    "加快「{category}」答題速度",
    "「{category}」の解答時間を短くする",
    "زد سرعتك في {category}",
    "{category} में गति बढ़ाएँ"
  ],
  "{category} accuracy is strong, but average time is {seconds}s.": [
    "Tu precisión en {category} es buena, pero tardas {seconds} s de media.",
    "Votre précision en {category} est bonne, mais il vous faut en moyenne {seconds} s.",
    "Bei „{category}“ ist die Genauigkeit gut. Im Schnitt brauchst du {seconds} s.",
    "Sua precisão em {category} é boa, mas o tempo médio é de {seconds} s.",
    "「{category}」正确率较高，但平均每题用时 {seconds} 秒。",
    "「{category}」正確率高，但平均每題耗時 {seconds} 秒。",
    "「{category}」の正答率は高いものの、平均で {seconds} 秒かかっています。",
    "دقتك في {category} عالية، لكن متوسط الوقت هو {seconds} ثانية.",
    "{category} में सटीकता अच्छी है, लेकिन औसत समय {seconds} सेकंड है।"
  ],
  "{seconds}s average solve time": [
    "{seconds} s de media por pregunta",
    "{seconds} s en moyenne par question",
    "durchschnittlich {seconds} s pro Frage",
    "média de {seconds} s por questão",
    "平均每题 {seconds} 秒",
    "平均每題 {seconds} 秒",
    "平均解答時間 {seconds} 秒",
    "متوسط وقت الحل {seconds} ثانية",
    "औसत हल समय {seconds} सेकंड"
  ],
  "Practice magnitude control": [
    "Practica los órdenes de magnitud",
    "Travailler les ordres de grandeur",
    "Größenordnungen üben",
    "Pratique ordens de grandeza",
    "练习判断数量级",
    "練習判斷數量級",
    "桁数の確認を練習する",
    "تدرّب على ضبط مراتب الأعداد",
    "संख्या के परिमाण का अभ्यास करें"
  ],
  "{count} magnitude errors suggest place-value or K/M/B conversion risk.": [
    "Se detectaron {count} errores de magnitud. Revisa el valor posicional y las conversiones K/M/B.",
    "Après {count} erreurs d’ordre de grandeur, vérifiez les valeurs de position et les conversions K/M/B.",
    "{count} Fehler bei der Größenordnung deuten auf Probleme mit Stellenwerten oder K/M/B-Umrechnungen hin.",
    "Os {count} erros de grandeza sugerem dificuldades com o valor posicional ou com conversões K/M/B.",
    "出现了 {count} 次数量级错误。请检查数位和 K/M/B 换算。",
    "出現了 {count} 次數量級錯誤。請檢查位值和 K/M/B 換算。",
    "桁の誤りが {count} 件ありました。位取りと K/M/B の換算を確認しましょう。",
    "بلغ عدد أخطاء مراتب الأعداد {count}. راجع القيمة المكانية والتحويل بين K/M/B.",
    "परिमाण की {count} गलतियाँ हुईं। स्थानीय मान और K/M/B रूपांतरण की जाँच करें।"
  ],
  "{count} magnitude errors": [
    "{count} errores de magnitud",
    "{count} erreurs d’ordre de grandeur",
    "{count} Fehler bei der Größenordnung",
    "{count} erros de grandeza",
    "{count} 次数量级错误",
    "{count} 次數量級錯誤",
    "桁の誤り {count} 件",
    "أخطاء مراتب الأعداد البالغ عددها {count}",
    "परिमाण की {count} गलतियाँ"
  ],
  "Review percentage points": [
    "Repasa los puntos porcentuales",
    "Revoir les points de pourcentage",
    "Prozentpunkte wiederholen",
    "Revise os pontos percentuais",
    "复习百分点",
    "複習百分點",
    "パーセントポイントを復習する",
    "راجع النقاط المئوية",
    "प्रतिशत अंकों की समीक्षा करें"
  ],
  "{count} percentage-point errors indicate percent change wording needs reinforcement.": [
    "Tras {count} errores de puntos porcentuales, repasa cómo se describen los cambios porcentuales.",
    "Après {count} erreurs sur les points de pourcentage, revoyez les formulations des variations en pourcentage.",
    "Nach {count} Fehlern bei Prozentpunkten lohnt sich ein Blick auf die Formulierungen zu prozentualen Änderungen.",
    "Após {count} erros de pontos percentuais, revise os enunciados sobre variação percentual.",
    "出现了 {count} 次百分点错误。请复习百分比变化的表述。",
    "出現了 {count} 次百分點錯誤。請複習百分比變化的表述。",
    "パーセントポイントの誤りが {count} 件ありました。変化率の表現を復習しましょう。",
    "بلغ عدد أخطاء النقاط المئوية {count}. راجع صياغة التغير النسبي.",
    "प्रतिशत अंकों की {count} गलतियाँ हुईं। प्रतिशत बदलाव की भाषा पर फिर ध्यान दें।"
  ],
  "{count} percentage-point errors": [
    "{count} errores de puntos porcentuales",
    "{count} erreurs sur les points de pourcentage",
    "{count} Fehler bei Prozentpunkten",
    "{count} erros de pontos percentuais",
    "{count} 次百分点错误",
    "{count} 次百分點錯誤",
    "パーセントポイントの誤り {count} 件",
    "أخطاء النقاط المئوية البالغ عددها {count}",
    "प्रतिशत अंकों की {count} गलतियाँ"
  ],
  "Strengthen reverse percentages": [
    "Refuerza el cálculo de porcentajes inversos",
    "Renforcer le calcul des pourcentages inversés",
    "Umgekehrte Prozentrechnung üben",
    "Reforce o cálculo de porcentagens inversas",
    "加强逆向百分比计算",
    "加強逆向百分比計算",
    "割合から元の値を求める練習",
    "طوّر مهارتك في حساب النسبة المئوية العكسية",
    "उल्टे प्रतिशत का अभ्यास करें"
  ],
  "{accuracy} reverse percentage accuracy": [
    "{accuracy} de precisión en porcentajes inversos",
    "{accuracy} de précision sur les pourcentages inversés",
    "{accuracy} Genauigkeit bei umgekehrter Prozentrechnung",
    "{accuracy} de precisão em porcentagens inversas",
    "逆向百分比正确率 {accuracy}",
    "逆向百分比正確率 {accuracy}",
    "逆算の正答率 {accuracy}",
    "دقة حساب النسبة المئوية العكسية {accuracy}",
    "उल्टे प्रतिशत में {accuracy} सटीकता"
  ],
  "Restart with a short warm-up": [
    "Retoma la práctica con un calentamiento breve",
    "Reprendre avec un court échauffement",
    "Mit kurzem Aufwärmen wieder einsteigen",
    "Retome com um aquecimento rápido",
    "用简短热身恢复练习",
    "用簡短暖身恢復練習",
    "短いウォームアップから再開する",
    "استأنف التدريب بتمرين إحماء قصير",
    "छोटे वार्म-अप से फिर शुरू करें"
  ],
  "Last completed session was {count} days ago.": [
    "Completaste tu última sesión hace {count} días.",
    "Votre dernière séance terminée remonte à {count} jours.",
    "Deine letzte abgeschlossene Sitzung liegt {count} Tage zurück.",
    "Você concluiu sua última sessão há {count} dias.",
    "上次完成练习是在 {count} 天前。",
    "上次完成練習是在 {count} 天前。",
    "最後に練習を完了したのは {count} 日前です。",
    "مضى على آخر جلسة أكملتها {count} يومًا.",
    "आपने पिछला सत्र {count} दिन पहले पूरा किया था।"
  ],
  "{count} days since last session": [
    "{count} días desde la última sesión",
    "{count} jours depuis la dernière séance",
    "{count} Tage seit der letzten Sitzung",
    "{count} dias desde a última sessão",
    "距上次练习 {count} 天",
    "距上次練習 {count} 天",
    "前回の練習から {count} 日",
    "مضى على آخر جلسة {count} يومًا",
    "पिछले सत्र से {count} दिन"
  ]
};

const localeOrder = ["es", "fr", "de", "pt", "zh-Hans", "zh-Hant", "ja", "ar", "hi"] as const;
export const recommendationsMessages: PartialMessageCatalog = {
  en: Object.fromEntries(Object.keys(keys).map((key) => [key, key])),
  ...Object.fromEntries(localeOrder.map((locale, index) => [
    locale, Object.fromEntries(Object.entries(keys).map(([key, values]) => [key, values[index]]))
  ]))
};

export const recommendationsDynamicKeys = Object.keys(keys);
