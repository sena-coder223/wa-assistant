# Mesaj Köməkçisi

WhatsApp Cloud API üzərində kiçik bizneslər üçün cavab köməkçisi. Qiymət suallarına cavab verir, qeydiyyat və sifariş sorğusu toplayır, mürəkkəb halı administratora ötürür. Xarici paket asılılığı yoxdur, Node.js 20.10+ tələb olunur.

## Vəziyyət: demo

| Yoxlanıb | Yoxlanmayıb |
|---|---|
| Avtomatik testlər (`npm test`), saxta AI və saxta Meta cavabları ilə | Real AI modelinin cavab keyfiyyəti |
| İmza yoxlaması, təkrar mesaj, icazəli nömrələr | Meta ilə real qoşulma |
| Qiymət, stok, iş saatı və tutum qaydaları | Vercel-də yerləşdirmə |

Real müştəriyə verməzdən əvvəl həll edilməli olanlar:

1. **Yaddaş müvəqqətidir.** Söhbət, təsdiq gözləyən sorğu, qeydiyyat və hesabat server yenidən başlayanda silinir. Vercel bir neçə instansiya işlədə bilər. `src/store.js` ilə eyni interfeysli daimi baza lazımdır.
2. **Administrator həmin nömrədən yaza bilmir.** Ötürülən müştəri ilə öz telefonundan əlaqə saxlayır. Eyni nömrədə tətbiq və API üçün Meta-nın Coexistence axını araşdırılmalıdır.
3. **Təcili hal açar sözlərlə tutulur.** Bu, tibbi triaj deyil və bütün ifadələri tuta bilməz.
4. **Sərbəst cavabın hamısı yoxlanmır.** Server qiymət, sifariş və qeydiyyatı yoxlayır, digər cümlələrin doğruluğu modeldən asılıdır.
5. **Klinika məlumatı** AI provayderinə gedir. Provayderin məlumat siyasətini və müştəri razılığını yoxlayın.
6. **Vercel Hobby** yalnız qeyri-kommersiya istifadəsi üçündür.

## Quraşdırma

Açarları yalnız hostinqin mühit dəyişənlərinə yazın. Repo-ya və söhbətə göndərməyin. Bütün dəyişənlər `.env.example` faylındadır.

### 1. AI açarı
https://console.groq.com/keys → `LLM_API_KEY`. Hesabınızın limitləri: https://console.groq.com/settings/limits

### 2. Meta (düymə adları təxminidir)
1. https://developers.facebook.com/apps/ → приложение «Mesaj Köməkçisi» → WhatsApp → «Настройка API».
2. «Идентификатор номера телефона» → `WA_PHONE_NUMBER_ID`.
3. «Управление списком номеров телефонов»: добавьте номера получателей.
4. «Настройки приложения» → «Основные» → «Секрет приложения» → `WA_APP_SECRET`.
5. Токен доступа → `WA_ACCESS_TOKEN`. Временный токен быстро истекает; постоянный создаётся через системного пользователя: https://business.facebook.com/settings/system-users (права `whatsapp_business_messaging`, `whatsapp_business_management`).
6. `WA_VERIFY_TOKEN` özünüz uydurduğunuz uzun təsadüfi mətndir.

### 3. Vercel
1. https://vercel.com/new ünvanından repo-nu import edin. Hobby planında private repo-ya yalnız Vercel komandasının sahibinin commit-i deploy olunur (https://vercel.com/docs/deployments/troubleshoot-project-collaboration). Başqa müəllif commit edirsə, repo public olmalı və ya Pro plan alınmalıdır.
2. Dəyişənləri əlavə edib yenidən deploy edin.
3. `https://<ünvan>/src/app.js` açılmamalıdır (404).

### 4. Webhook
https://developers.facebook.com/apps/ → приложение → WhatsApp → «Конфигурация»:
- URL обратного вызова: `https://<ünvan>/api/webhook`
- Подтверждение маркера: `WA_VERIFY_TOKEN`
- Подпишитесь на поле `messages`.

## Administrator
Botun nömrəsinə `ADMIN_NUMBER`-dən yazılır:
- `hesabat`: günün hesabatı
- `davam 99450XXXXXXX`: ötürülmüş müştəriyə bot yenidən cavab verir (əks halda 2 saat susur)

Telegram dəyişənləri boşdursa, bildirişlər WhatsApp ilə administratora gedir. Bu, yalnız administrator son 24 saatda bota yazıbsa çatır.

## Yerli yoxlama
```
npm test
cp .env.example .env
npm run chat
npm run dialogues
```
`dialogues` 10 ssenarini real modellə yoxlayır.

## Profil
Biznes məlumatı `profiles/*.json` fayllarındadır. İçindəki ad, ünvan və qiymətlər nümunədir. `BUSINESS_PROFILE` ilə seçilir; yeni profil `src/profiles.js` faylına əlavə edilməlidir.
