import type { PartialMessageCatalog } from "@/features/i18n/i18n";

const localeOrder = ["es", "fr", "de", "pt", "zh-Hans", "zh-Hant", "ja", "ar", "hi"] as const;
type Translations = readonly [string, string, string, string, string, string, string, string, string];

const keys: Record<string, Translations> = {
  "Saved personal data changed. Review the updated counts and confirm again.": [
    "Los datos personales guardados cambiaron. Revisa las cantidades actualizadas y vuelve a confirmar.",
    "Les données personnelles enregistrées ont changé. Vérifiez les nouveaux totaux et confirmez à nouveau.",
    "Die gespeicherten persönlichen Daten haben sich geändert. Prüfe die aktuellen Anzahlen und bestätige erneut.",
    "Os dados pessoais salvos mudaram. Confira os totais atualizados e confirme de novo.",
    "已保存的个人数据有变化。请核对更新后的数量并再次确认。",
    "已儲存的個人資料有變動。請核對更新後的數量並再次確認。",
    "保存された個人データが変更されました。最新の件数を確認し、もう一度承認してください。",
    "تغيّرت البيانات الشخصية المحفوظة. راجع الأعداد المحدّثة ثم أكّد من جديد.",
    "सहेजा गया निजी डेटा बदल गया है। नई संख्याएँ जाँचें और फिर से पुष्टि करें।"
  ],
  "The installed pack changed. Review it again before removing.": [
    "El paquete instalado cambió. Revísalo de nuevo antes de eliminarlo.",
    "Le pack installé a changé. Vérifiez-le à nouveau avant de le supprimer.",
    "Das installierte Paket hat sich geändert. Prüfe es vor dem Entfernen erneut.",
    "O pacote instalado mudou. Confira novamente antes de removê-lo.",
    "已安装的题包有变化。移除前请再次检查。",
    "已安裝的題包有變動。移除前請再次檢查。",
    "インストール済みのパックが変更されました。削除前に再度確認してください。",
    "تغيّرت الحزمة المثبّتة. راجعها مجددًا قبل إزالتها.",
    "इंस्टॉल किया गया पैक बदल गया है। हटाने से पहले इसे फिर से जाँचें।"
  ],
  "Your preparation profile changed in another tab. Reload before editing the saved profile.": [
    "Tu perfil de preparación cambió en otra pestaña. Recarga la página antes de editar el perfil guardado.",
    "Votre profil de préparation a changé dans un autre onglet. Rechargez la page avant de le modifier.",
    "Dein Vorbereitungsprofil wurde in einem anderen Tab geändert. Lade die Seite vor dem Bearbeiten neu.",
    "Seu perfil de preparação mudou em outra aba. Recarregue a página antes de editar o perfil salvo.",
    "备考资料已在其他标签页更改。编辑已保存的资料前请重新加载。",
    "備考資料已在其他分頁變更。編輯已儲存的資料前請重新載入。",
    "別のタブで準備プロフィールが変更されました。保存済みのプロフィールを編集する前に再読み込みしてください。",
    "تغيّر ملف التحضير في علامة تبويب أخرى. أعد تحميل الصفحة قبل تعديل الملف المحفوظ.",
    "आपकी तैयारी की प्रोफ़ाइल दूसरे टैब में बदल गई है। सहेजी गई प्रोफ़ाइल संपादित करने से पहले पेज फिर से लोड करें।"
  ],
  "Use 100,000 characters or fewer for notes.": [
    "Usa un máximo de 100.000 caracteres para las notas.",
    "Limitez les notes à 100 000 caractères.",
    "Verwende höchstens 100.000 Zeichen für Notizen.",
    "Use no máximo 100.000 caracteres nas notas.",
    "备注不能超过 100,000 个字符。",
    "備註不可超過 100,000 個字元。",
    "メモは100,000文字以内にしてください。",
    "استخدم ١٠٠٬٠٠٠ حرف أو أقل للملاحظات.",
    "नोट्स में अधिकतम 1,00,000 अक्षर लिखें।"
  ],
  "Leave this active session? A local save is still pending.": [
    "¿Salir de esta sesión? Aún hay datos pendientes de guardar en este dispositivo.",
    "Quitter cette séance ? Un enregistrement local est encore en cours.",
    "Diese Sitzung verlassen? Ein lokaler Speichervorgang läuft noch.",
    "Sair desta sessão? Ainda há um salvamento local em andamento.",
    "要离开当前练习吗？本地保存尚未完成。",
    "要離開目前的練習嗎？本機儲存尚未完成。",
    "このセッションを終了しますか？端末への保存がまだ完了していません。",
    "هل تريد مغادرة الجلسة؟ ما زال الحفظ على الجهاز جاريًا.",
    "इस सत्र से बाहर जाएँ? इस डिवाइस पर सहेजना अभी बाकी है।"
  ],
  "Continue without saving this answer? You will lose the option to retry saving it.": [
    "¿Continuar sin guardar esta respuesta? Ya no podrás volver a intentar guardarla.",
    "Continuer sans enregistrer cette réponse ? Vous ne pourrez plus réessayer de l’enregistrer.",
    "Ohne Speichern dieser Antwort fortfahren? Danach kannst du das Speichern nicht erneut versuchen.",
    "Continuar sem salvar esta resposta? Não será possível tentar salvá-la novamente.",
    "要在未保存本次答案的情况下继续吗？之后将无法重试保存。",
    "要在未儲存這次答案的情況下繼續嗎？之後將無法重試儲存。",
    "この回答を保存せずに続けますか？後から保存を再試行することはできません。",
    "هل تريد المتابعة من دون حفظ الإجابة؟ لن تتمكن من إعادة محاولة حفظها.",
    "इस उत्तर को सहेजे बिना जारी रखें? बाद में इसे सहेजने की दोबारा कोशिश नहीं कर सकेंगे।"
  ],
  "{count} error": [
    "{count} error",
    "{count} erreur",
    "{count} Fehler",
    "{count} erro",
    "{count} 个错误",
    "{count} 個錯誤",
    "誤答 {count} 件",
    "{count} خطأ",
    "{count} गलती"
  ],
  "{count} errors": [
    "{count} errores",
    "{count} erreurs",
    "{count} Fehler",
    "{count} erros",
    "{count} 个错误",
    "{count} 個錯誤",
    "誤答 {count} 件",
    "عدد الأخطاء {count}",
    "{count} गलतियाँ"
  ],
  "Frequent pattern": [
    "Patrón frecuente",
    "Tendance fréquente",
    "Häufiges Muster",
    "Padrão frequente",
    "常见模式",
    "常見模式",
    "頻出パターン",
    "نمط متكرر",
    "बार-बार होने वाली गलती"
  ],
  "Observed": [
    "Detectado",
    "Observé",
    "Beobachtet",
    "Observado",
    "已发现",
    "已發現",
    "検出済み",
    "مرصود",
    "देखा गया"
  ],
  "At accuracy target": [
    "Meta de precisión alcanzada",
    "Objectif de précision atteint",
    "Genauigkeitsziel erreicht",
    "Meta de precisão atingida",
    "准确率达标",
    "正確率達標",
    "正答率が目標どおり",
    "تم بلوغ هدف الدقة",
    "सटीकता का लक्ष्य पूरा"
  ],
  "At pace target": [
    "Meta de ritmo alcanzada",
    "Objectif de rythme atteint",
    "Tempoziel erreicht",
    "Meta de ritmo atingida",
    "用时达标",
    "用時達標",
    "ペースが目標どおり",
    "تم بلوغ هدف الوتيرة",
    "गति का लक्ष्य पूरा"
  ],
  "Enough data for a read": [
    "Hay datos suficientes",
    "Données suffisantes",
    "Ausreichend Daten",
    "Dados suficientes",
    "数据足够",
    "資料足夠",
    "十分なデータあり",
    "بيانات كافية للتقييم",
    "आकलन के लिए पर्याप्त डेटा"
  ],
  "More data needed": [
    "Faltan datos",
    "Plus de données nécessaires",
    "Mehr Daten erforderlich",
    "Mais dados necessários",
    "需要更多数据",
    "需要更多資料",
    "データ不足",
    "نحتاج إلى مزيد من البيانات",
    "और डेटा चाहिए"
  ],
  "On target": [
    "En la meta",
    "Objectif atteint",
    "Im Zielbereich",
    "Dentro da meta",
    "达标",
    "達標",
    "目標達成",
    "ضمن الهدف",
    "लक्ष्य पर"
  ],
  "Accuracy and pace": [
    "Precisión y ritmo",
    "Précision et rythme",
    "Genauigkeit und Tempo",
    "Precisão e ritmo",
    "准确率与速度",
    "正確率與速度",
    "正答率とペース",
    "الدقة والوتيرة",
    "सटीकता और गति"
  ],
  "Accuracy focus": [
    "Prioriza la precisión",
    "Priorité à la précision",
    "Schwerpunkt Genauigkeit",
    "Foco na precisão",
    "重点提升准确率",
    "優先提升正確率",
    "正答率を優先",
    "التركيز على الدقة",
    "सटीकता पर ध्यान दें"
  ],
  "Pace focus": [
    "Prioriza el ritmo",
    "Priorité au rythme",
    "Schwerpunkt Tempo",
    "Foco no ritmo",
    "重点提升速度",
    "優先提升速度",
    "ペースを優先",
    "التركيز على الوتيرة",
    "गति पर ध्यान दें"
  ],
  "{points} pts above accuracy target": [
    "{points} puntos por encima de la meta de precisión",
    "{points} pts au-dessus de l’objectif de précision",
    "{points} Punkte über dem Genauigkeitsziel",
    "{points} pontos acima da meta de precisão",
    "比目标准确率高 {points} 个百分点",
    "比目標正確率高 {points} 個百分點",
    "目標正答率を {points} ポイント上回る",
    "فوق هدف الدقة بمقدار {points} نقطة",
    "सटीकता के लक्ष्य से {points} अंक ऊपर"
  ],
  "{points} pts below accuracy target": [
    "{points} puntos por debajo de la meta de precisión",
    "{points} pts sous l’objectif de précision",
    "{points} Punkte unter dem Genauigkeitsziel",
    "{points} pontos abaixo da meta de precisão",
    "比目标准确率低 {points} 个百分点",
    "比目標正確率低 {points} 個百分點",
    "目標正答率を {points} ポイント下回る",
    "أقل من هدف الدقة بمقدار {points} نقطة",
    "सटीकता के लक्ष्य से {points} अंक नीचे"
  ],
  "{seconds}s faster than pace target": [
    "{seconds} s más rápido que el ritmo objetivo",
    "{seconds} s d’avance sur l’objectif",
    "{seconds} Sek. schneller als das Tempoziel",
    "{seconds} s mais rápido que a meta",
    "比目标用时快 {seconds} 秒",
    "比目標用時快 {seconds} 秒",
    "目標より {seconds} 秒速い",
    "أسرع من الهدف بمقدار {seconds} ثانية",
    "लक्ष्य से {seconds} सेकंड तेज़"
  ],
  "{seconds}s slower than pace target": [
    "{seconds} s más lento que el ritmo objetivo",
    "{seconds} s de retard sur l’objectif",
    "{seconds} Sek. langsamer als das Tempoziel",
    "{seconds} s mais lento que a meta",
    "比目标用时慢 {seconds} 秒",
    "比目標用時慢 {seconds} 秒",
    "目標より {seconds} 秒遅い",
    "أبطأ من الهدف بمقدار {seconds} ثانية",
    "लक्ष्य से {seconds} सेकंड धीमा"
  ],
  "{count} more question for a read": [
    "Falta {count} pregunta para evaluar",
    "Encore {count} question pour évaluer",
    "Noch {count} Frage zur Einschätzung",
    "Falta {count} questão para avaliar",
    "还需 {count} 道题才能评估",
    "還需 {count} 題才能評估",
    "評価にはあと {count} 問必要",
    "عدد الأسئلة المتبقية للتقييم {count}",
    "आकलन के लिए {count} और प्रश्न"
  ],
  "{count} more questions for a read": [
    "Faltan {count} preguntas para evaluar",
    "Encore {count} questions pour évaluer",
    "Noch {count} Fragen zur Einschätzung",
    "Faltam {count} questões para avaliar",
    "还需 {count} 道题才能评估",
    "還需 {count} 題才能評估",
    "評価にはあと {count} 問必要",
    "عدد الأسئلة المتبقية للتقييم {count}",
    "आकलन के लिए {count} और प्रश्न"
  ],
  "Case Math": [
    "Cálculos de casos",
    "Calculs d’étude de cas",
    "Rechnen in Fallstudien",
    "Cálculos de casos",
    "案例计算",
    "案例計算",
    "ケース計算",
    "حسابات الحالات",
    "केस गणित"
  ],
  "Exhibit Math": [
    "Cálculos con gráficos",
    "Calculs sur documents",
    "Rechnen mit Diagrammen",
    "Cálculos com gráficos",
    "图表计算",
    "圖表計算",
    "資料を使った計算",
    "حسابات المعروضات",
    "प्रदर्शित आँकड़ों की गणना"
  ],
  "Fractions And Decimals": [
    "Fracciones y decimales",
    "Fractions et décimales",
    "Brüche und Dezimalzahlen",
    "Frações e decimais",
    "分数与小数",
    "分數與小數",
    "分数と小数",
    "الكسور والأعداد العشرية",
    "भिन्न और दशमलव"
  ],
  "Growth And Compounding": [
    "Crecimiento y capitalización",
    "Croissance et capitalisation",
    "Wachstum und Zinseszins",
    "Crescimento e capitalização",
    "增长与复利",
    "成長與複利",
    "成長と複利",
    "النمو والتراكم",
    "वृद्धि और चक्रवृद्धि"
  ],
  "Order": [
    "Orden",
    "Ordre",
    "Reihenfolge",
    "Ordem",
    "顺序",
    "順序",
    "順番",
    "الترتيب",
    "क्रम"
  ],
  "Due - weak - balanced": [
    "Pendientes - puntos débiles - variedad",
    "Révisions - points faibles - équilibre",
    "Fällig - Schwächen - ausgewogen",
    "Pendentes - pontos fracos - variedade",
    "到期复习 - 薄弱项 - 均衡练习",
    "到期複習 - 弱項 - 均衡練習",
    "復習 - 弱点 - 総合練習",
    "مراجعة - نقاط ضعف - تنويع",
    "देय - कमज़ोर - संतुलित"
  ],
  "Length": [
    "Duración",
    "Longueur",
    "Umfang",
    "Extensão",
    "题量",
    "題數",
    "問題数",
    "الطول",
    "लंबाई"
  ],
  "Instant feedback": [
    "Comentarios inmediatos",
    "Retour immédiat",
    "Sofortige Rückmeldung",
    "Retorno imediato",
    "即时反馈",
    "即時回饋",
    "即時フィードバック",
    "ملاحظات فورية",
    "तुरंत प्रतिक्रिया"
  ],
  "Targets weak skills first, then rounds out the set with balanced local practice.": [
    "Empieza por los puntos débiles y termina con práctica variada en este dispositivo.",
    "Travaillez d’abord vos points faibles, puis complétez par des exercices variés sur cet appareil.",
    "Übe zuerst deine Schwächen, dann folgt eine ausgewogene Auswahl auf diesem Gerät.",
    "Comece pelos pontos fracos e termine com exercícios variados neste dispositivo.",
    "先练习薄弱项，再完成均衡的本地练习。",
    "先練習弱項，再完成均衡的本機練習。",
    "弱点を優先した後、端末内の問題をバランスよく練習します。",
    "ابدأ بنقاط الضعف ثم أكمل بتمارين متنوعة على هذا الجهاز.",
    "पहले कमज़ोर कौशल का अभ्यास करें, फिर इस डिवाइस पर संतुलित अभ्यास करें।"
  ],
  "Starts with {questions} due for review, then targets weak skills and balanced practice.": [
    "Primero repasa {questions} pendientes y luego combina puntos débiles y práctica variada.",
    "Révisez d’abord les questions prévues ({questions}), puis travaillez vos points faibles et variez les exercices.",
    "Beginne mit der fälligen Wiederholung ({questions}), dann folgen Schwächen und ausgewogene Übungen.",
    "Comece pela revisão pendente ({questions}), depois trabalhe os pontos fracos e varie os exercícios.",
    "先复习到期的 {questions}，然后针对薄弱项进行均衡练习。",
    "先複習到期的 {questions}，再針對弱項進行均衡練習。",
    "まず復習時期の {questions} に取り組み、弱点を補強して総合練習を行います。",
    "ابدأ بالمراجعة المستحقة ({questions}) ثم ركّز على نقاط الضعف ونوّع التمارين.",
    "पहले देय प्रश्नों ({questions}) की समीक्षा करें, फिर कमज़ोर कौशल और संतुलित अभ्यास पर ध्यान दें।"
  ],
  "Formula mismatch": [
    "Fórmula incorrecta",
    "Formule inadaptée",
    "Falsche Formel",
    "Fórmula incorreta",
    "公式不符",
    "公式不符",
    "式の不一致",
    "صيغة غير ملائمة",
    "गलत सूत्र"
  ],
  "Interpretation issue": [
    "Error de interpretación",
    "Erreur d’interprétation",
    "Interpretationsfehler",
    "Erro de interpretação",
    "解读有误",
    "解讀有誤",
    "解釈の誤り",
    "خطأ في التفسير",
    "व्याख्या में गलती"
  ],
  "Magnitude issue": [
    "Error de magnitud",
    "Erreur d’ordre de grandeur",
    "Falsche Größenordnung",
    "Erro de grandeza",
    "数量级错误",
    "數量級錯誤",
    "桁の誤り",
    "خطأ في الرتبة العددية",
    "परिमाण में गलती"
  ],
  "No error": [
    "Sin errores",
    "Aucune erreur",
    "Kein Fehler",
    "Sem erro",
    "无错误",
    "無錯誤",
    "誤りなし",
    "لا أخطاء",
    "कोई गलती नहीं"
  ],
  "Percentage-point mixup": [
    "Confusión con puntos porcentuales",
    "Confusion sur les points de pourcentage",
    "Prozentpunkte verwechselt",
    "Confusão com pontos percentuais",
    "混淆百分点",
    "混淆百分點",
    "パーセントポイントの混同",
    "خلط في النقاط المئوية",
    "प्रतिशत अंक में भ्रम"
  ],
  "Rounding issue": [
    "Error de redondeo",
    "Erreur d’arrondi",
    "Rundungsfehler",
    "Erro de arredondamento",
    "舍入错误",
    "四捨五入錯誤",
    "丸め誤差",
    "خطأ في التقريب",
    "पूर्णांकन में गलती"
  ],
  "Setup issue": [
    "Error de planteamiento",
    "Erreur de mise en équation",
    "Fehler im Ansatz",
    "Erro na montagem",
    "列式错误",
    "列式錯誤",
    "立式の誤り",
    "خطأ في إعداد المسألة",
    "समीकरण बनाने में गलती"
  ],
  "Slow down the intermediate calculation and write one clean operation at a time.": [
    "Haz los pasos intermedios con calma y escribe una operación a la vez.",
    "Ralentissez et notez une seule opération à chaque étape intermédiaire.",
    "Rechne die Zwischenschritte in Ruhe und schreibe jede Rechenoperation einzeln auf.",
    "Faça as etapas intermediárias com calma e escreva uma operação por vez.",
    "放慢中间步骤，每次写清一个运算。",
    "放慢中間步驟，每次寫清一個運算。",
    "途中の計算は急がず、演算を一つずつ書きましょう。",
    "تمهّل في الحسابات الوسيطة واكتب كل عملية على حدة.",
    "बीच की गणना धीरे करें और एक बार में एक ही क्रिया साफ़ लिखें।"
  ],
  "The setup looked usable, but the numeric calculation landed on the wrong value.": [
    "El planteamiento parecía válido, pero el cálculo dio un valor incorrecto.",
    "Le raisonnement semblait correct, mais le calcul a donné une valeur erronée.",
    "Der Ansatz schien zu passen, doch das Rechenergebnis war falsch.",
    "A montagem parecia correta, mas o cálculo deu um valor incorreto.",
    "列式看似合理，数值计算有误。",
    "列式看似合理，數值計算有誤。",
    "式は妥当でしたが、計算結果が違いました。",
    "بدت طريقة الحل مناسبة لكن نتيجة الحساب خاطئة.",
    "तरीका सही लगा, पर गणना से गलत मान निकला।"
  ],
  "Review the formula shape before solving and name each input before substituting values.": [
    "Revisa la fórmula e identifica cada variable antes de sustituir valores.",
    "Vérifiez la formule et identifiez chaque variable avant d’insérer les valeurs.",
    "Prüfe die Formel und benenne jede Eingangsgröße, bevor du Werte einsetzt.",
    "Confira a fórmula e identifique cada variável antes de inserir os valores.",
    "先检查公式并明确各变量，再代入数值。",
    "先檢查公式並確認各變數，再代入數值。",
    "数値を代入する前に、式と各変数の意味を確認しましょう。",
    "راجع الصيغة وحدّد كل متغير قبل التعويض بالقيم.",
    "मान रखने से पहले सूत्र जाँचें और हर चर पहचानें।"
  ],
  "The selected relationship or equation did not match the question.": [
    "La relación o ecuación elegida no correspondía a la pregunta.",
    "La relation ou l’équation choisie ne correspondait pas à la question.",
    "Die gewählte Beziehung oder Gleichung passte nicht zur Frage.",
    "A relação ou equação escolhida não correspondia à pergunta.",
    "所选关系或等式不符合题意。",
    "所選關係或等式不符合題意。",
    "選んだ関係や式が設問に合っていませんでした。",
    "العلاقة أو المعادلة المختارة لا تناسب السؤال.",
    "चुना गया संबंध या समीकरण प्रश्न से मेल नहीं खाता।"
  ],
  "Restate what the final number means before submitting the answer.": [
    "Antes de responder, explica qué significa la cifra final.",
    "Avant de répondre, reformulez le sens du chiffre final.",
    "Erkläre vor dem Absenden, was die letzte Zahl aussagt.",
    "Antes de enviar, explique o que significa o número final.",
    "提交前说明最终数字的含义。",
    "提交前說明最終數字的意義。",
    "回答前に最終的な数字の意味を言い直しましょう。",
    "وضّح معنى الرقم النهائي قبل إرسال الإجابة.",
    "उत्तर भेजने से पहले अंतिम संख्या का अर्थ अपने शब्दों में बताएँ।"
  ],
  "The math may be present, but the business meaning or conclusion needs work.": [
    "El cálculo puede ser válido, pero falta precisar la conclusión empresarial.",
    "Le calcul peut convenir, mais la conclusion pour l’entreprise reste à préciser.",
    "Die Rechnung kann stimmen, doch die geschäftliche Bedeutung oder das Fazit bleibt unklar.",
    "O cálculo pode estar correto, mas a conclusão para o negócio precisa de ajustes.",
    "计算可能正确，但业务含义或结论还需完善。",
    "計算可能正確，但商業意義或結論仍需完善。",
    "計算ができても、事業上の意味や結論に改善の余地があります。",
    "قد يكون الحساب صحيحًا لكن الاستنتاج أو دلالته التجارية بحاجة إلى تحسين.",
    "गणना सही हो सकती है, पर व्यावसायिक अर्थ या नतीजे में सुधार चाहिए।"
  ],
  "Practice K/M/B conversions and estimate the expected order of magnitude before calculating.": [
    "Practica las conversiones K/M/B y estima el orden de magnitud antes de calcular.",
    "Exercez-vous aux conversions K/M/B et estimez l’ordre de grandeur avant de calculer.",
    "Übe K/M/B-Umrechnungen und schätze vor dem Rechnen die Größenordnung.",
    "Pratique conversões de K/M/B e estime a ordem de grandeza antes de calcular.",
    "练习 K/M/B 换算，计算前先估计数量级。",
    "練習 K/M/B 換算，計算前先估計數量級。",
    "K/M/B の換算を練習し、計算前に桁を見積もりましょう。",
    "تمرّن على تحويلات K/M/B وقدّر الرتبة العددية قبل الحساب.",
    "K/M/B का रूपांतरण सीखें और गणना से पहले परिमाण का अनुमान लगाएँ।"
  ],
  "The answer was in the wrong size range, often from place value or unit scale drift.": [
    "El resultado tenía otra magnitud, a menudo por un error de posición o escala.",
    "L’ordre de grandeur était incorrect, souvent à cause d’un décalage de rang ou d’unité.",
    "Die Größenordnung war falsch. Häufig liegt das am Stellenwert oder an der Einheit.",
    "A ordem de grandeza estava incorreta, muitas vezes por erro na posição ou escala da unidade.",
    "数量级不对，常见原因是位值或单位倍率错误。",
    "數量級不對，常見原因是位值或單位倍率錯誤。",
    "桁数が違いました。位取りや単位の倍率を確認しましょう。",
    "الرتبة العددية خاطئة، وغالبًا يرجع ذلك إلى قيمة المنزلة أو مقياس الوحدة.",
    "परिमाण गलत था, अक्सर स्थानमान या इकाई का पैमाना बदलने से ऐसा होता है।"
  ],
  "Keep the current rhythm.": [
    "Mantén el ritmo actual.",
    "Gardez ce rythme.",
    "Behalte dein Tempo bei.",
    "Mantenha o ritmo atual.",
    "保持当前节奏。",
    "保持目前節奏。",
    "今のペースを続けましょう。",
    "حافظ على الوتيرة الحالية.",
    "मौजूदा गति बनाए रखें।"
  ],
  "No error was recorded for the response.": [
    "No se registró ningún error en la respuesta.",
    "Aucune erreur enregistrée pour cette réponse.",
    "Für diese Antwort wurde kein Fehler erfasst.",
    "Nenhum erro foi registrado nesta resposta.",
    "此答案未记录错误。",
    "此答案未記錄錯誤。",
    "この回答に誤りは記録されていません。",
    "لم يُسجّل أي خطأ في هذه الإجابة.",
    "इस उत्तर के लिए कोई गलती दर्ज नहीं हुई।"
  ],
  "Separate percent change from percentage-point change before doing the calculation.": [
    "Antes de calcular, distingue la variación porcentual de la diferencia en puntos porcentuales.",
    "Distinguez la variation relative de l’écart en points de pourcentage avant le calcul.",
    "Unterscheide vor dem Rechnen die prozentuale Änderung von der Änderung in Prozentpunkten.",
    "Antes de calcular, diferencie variação percentual e variação em pontos percentuais.",
    "计算前先区分百分比变化与百分点变化。",
    "計算前先區分百分比變化與百分點變化。",
    "計算前に変化率とパーセントポイントの差を区別しましょう。",
    "ميّز بين التغير النسبي والتغير بالنقاط المئوية قبل الحساب.",
    "गणना से पहले प्रतिशत बदलाव और प्रतिशत अंकों के अंतर को अलग समझें।"
  ],
  "The answer mixed up percentage change wording with percentage-point movement.": [
    "La respuesta confundió la variación porcentual con los puntos porcentuales.",
    "La réponse confond la variation en pourcentage et l’écart en points de pourcentage.",
    "In der Antwort wurden prozentuale Änderung und Prozentpunkte verwechselt.",
    "A resposta confundiu variação percentual e pontos percentuais.",
    "答案混淆了百分比变化和百分点变化。",
    "答案混淆了百分比變化和百分點變化。",
    "変化率とパーセントポイントの差が混同されていました。",
    "خلطت الإجابة بين نسبة التغير والتغير بالنقاط المئوية.",
    "उत्तर में प्रतिशत बदलाव और प्रतिशत अंकों के अंतर को मिला दिया गया।"
  ],
  "Carry one extra digit through the calculation, then round only at the end.": [
    "Conserva un dígito más durante el cálculo y redondea solo al final.",
    "Gardez un chiffre de plus et arrondissez uniquement à la fin.",
    "Rechne mit einer zusätzlichen Stelle und runde erst am Ende.",
    "Mantenha um dígito a mais no cálculo e arredonde apenas no final.",
    "计算时多保留一位，最后再舍入。",
    "計算時多保留一位，最後再四捨五入。",
    "計算中は一桁多く残し、最後に丸めましょう。",
    "احتفظ بخانة إضافية أثناء الحساب وقرّب في النهاية فقط.",
    "गणना में एक अतिरिक्त अंक रखें और अंत में ही पूर्णांकन करें।"
  ],
  "The answer was close, but rounding happened too early or outside the allowed tolerance.": [
    "La respuesta se acercó, pero se redondeó antes de tiempo o fuera del margen permitido.",
    "La réponse était proche, mais l’arrondi était prématuré ou hors tolérance.",
    "Die Antwort lag nahe am Ergebnis, doch die Rundung war zu früh oder außerhalb der Toleranz.",
    "A resposta ficou próxima, mas o arredondamento foi precoce ou fora da tolerância.",
    "答案接近，但舍入过早或超出容差。",
    "答案接近，但四捨五入過早或超出容許範圍。",
    "近い値でしたが、早すぎる丸めや許容範囲外の丸めがありました。",
    "كانت الإجابة قريبة لكن التقريب كان مبكرًا أو تجاوز الهامش المسموح.",
    "उत्तर क़रीब था, पर पूर्णांकन जल्दी हुआ या सीमा से बाहर था।"
  ],
  "Translate the prompt into givens, missing value, and equation before calculating.": [
    "Identifica los datos, la incógnita y la ecuación antes de calcular.",
    "Repérez les données, l’inconnue et l’équation avant le calcul.",
    "Notiere vor dem Rechnen die gegebenen Werte, die gesuchte Größe und die Gleichung.",
    "Identifique os dados, a incógnita e a equação antes de calcular.",
    "计算前列出已知量、未知量和方程。",
    "計算前列出已知數、未知數和方程式。",
    "計算前に既知の値、求める値、式を整理しましょう。",
    "حدّد المعطيات والمجهول والمعادلة قبل الحساب.",
    "गणना से पहले दिए गए मान, अज्ञात मान और समीकरण लिखें।"
  ],
  "The problem structure was set up incorrectly before the arithmetic began.": [
    "El planteamiento ya era incorrecto antes de empezar el cálculo.",
    "La mise en équation était incorrecte dès le départ.",
    "Schon der Rechenansatz war falsch.",
    "A montagem do problema estava incorreta antes do cálculo.",
    "运算前的解题思路有误。",
    "運算前的解題架構有誤。",
    "計算を始める前の立式に誤りがありました。",
    "كان إعداد المسألة خاطئًا قبل بدء الحساب.",
    "गणना शुरू होने से पहले ही समस्या का ढाँचा गलत था।"
  ],
  "Use a shorter untimed set to rebuild speed without pressure, then return to timing.": [
    "Practica una serie corta sin tiempo para retomar el ritmo y luego vuelve al cronómetro.",
    "Reprenez le rythme avec une courte série sans limite de temps, puis réactivez le chronomètre.",
    "Übe erst eine kurze Serie ohne Zeitdruck, dann wieder mit Zeitlimit.",
    "Recupere o ritmo com uma série curta sem limite de tempo e depois volte ao cronômetro.",
    "先做一组较短的不限时练习恢复速度，再恢复计时。",
    "先做一組較短的不限時練習恢復速度，再恢復計時。",
    "短い時間無制限の練習でペースを戻し、再び時間を計りましょう。",
    "استعد سرعتك بتمارين قصيرة بلا ضغط زمني ثم عُد إلى التوقيت.",
    "छोटे अभ्यास में बिना समय सीमा के गति सुधारें, फिर टाइमर के साथ अभ्यास करें।"
  ],
  "The question ran out of time before a recorded answer was completed.": [
    "El tiempo se agotó antes de completar la respuesta.",
    "Le temps a expiré avant que la réponse soit terminée.",
    "Die Zeit war vor Abschluss der Antwort abgelaufen.",
    "O tempo acabou antes da conclusão da resposta.",
    "作答完成前时间已到。",
    "作答完成前時間已到。",
    "回答を終える前に時間切れになりました。",
    "انتهى الوقت قبل إكمال الإجابة.",
    "उत्तर पूरा होने से पहले समय समाप्त हो गया।"
  ],
  "Say the unit aloud and include it in the final answer check.": [
    "Di la unidad en voz alta y compruébala al revisar la respuesta.",
    "Dites l’unité à voix haute et vérifiez-la avec la réponse finale.",
    "Sprich die Einheit laut aus und prüfe sie beim Endergebnis.",
    "Diga a unidade em voz alta e confira-a na resposta final.",
    "读出单位并在检查最终答案时核对。",
    "念出單位並在檢查最終答案時核對。",
    "単位を声に出し、最終確認にも含めましょう。",
    "انطق الوحدة بصوت عالٍ وتحقق منها في الإجابة النهائية.",
    "इकाई बोलकर पढ़ें और अंतिम उत्तर में उसे भी जाँचें।"
  ],
  "The number was close, but the submitted unit did not match the expected unit.": [
    "El número se acercó, pero la unidad no coincidía con la esperada.",
    "Le nombre était proche, mais l’unité ne correspondait pas à celle attendue.",
    "Der Wert war nah am Ergebnis, doch die Einheit stimmte nicht.",
    "O valor ficou próximo, mas a unidade enviada era diferente da esperada.",
    "数字接近，但所填单位与预期不符。",
    "數字接近，但所填單位與預期不符。",
    "値は近かったものの、回答の単位が指定と違いました。",
    "كان الرقم قريبًا لكن الوحدة لا تطابق الوحدة المتوقعة.",
    "संख्या क़रीब थी, पर उत्तर की इकाई अपेक्षित इकाई से मेल नहीं खाती।"
  ]
};

export const progressDetailsDynamicKeys = Object.keys(keys);
export const progressDetailsMessages = {
  en: Object.fromEntries(progressDetailsDynamicKeys.map((key) => [key, key])),
  ...Object.fromEntries(localeOrder.map((locale, index) => [
    locale,
    Object.fromEntries(Object.entries(keys).map(([key, translations]) => [key, translations[index]]))
  ]))
} satisfies PartialMessageCatalog;
