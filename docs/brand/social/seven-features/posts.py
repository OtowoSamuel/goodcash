import re,sys
posts=[("1 Your 2026","Your 2026 with GoodCash is ready.\n\nSee your first cash out, your best month, how many people you sent G$ to, and your 2026 style.\n\nOpen GoodCash and tap \"See your year\". It's there until 7 January.\n\nWhat style did you get?"),
("2 Cash out","Have G$? Turn it into naira in your bank.\n\n1. Open GoodCash\n2. Enter how much G$\n3. Add your bank account and confirm\n\nYou see the naira you'll get before you confirm. Works with any Nigerian bank."),
("3 Claim","Free G$, every day.\n\nIf GoodDollar has verified you, you can claim your daily G$ right inside GoodCash. Open the app, tap Claim, done.\n\nCome back tomorrow and claim again.\n\nHave you claimed today?"),
("4 Add G$","You can add G$ with naira on GoodCash.\n\nEnter an amount, then pay by transfer from your own bank account. The G$ goes to your wallet by itself, usually in a few minutes."),
("5 Send","Stop copying long wallet addresses.\n\nOn GoodCash you can send G$ to a @name. Type the name, check the person's picture, and send.\n\nDrop your @name below so people can find you."),
("6 Savings target","Saving your G$ for something?\n\nSet a savings target on GoodCash. Rent, school fees, a phone, anything. You'll see how close you are each time you open the app.\n\nYour G$ stays in your own wallet.\n\nWhat are you saving for?"),
("7 Share and badges","Your cash out landed? Show people it works.\n\nGoodCash makes a picture you can share on WhatsApp Status or X. You choose if the amount shows.\n\nYou also collect badges: first cash out, 5, 10, 25 and more.\n\nWhich badge are you on?")]
links="Start here: https://goodcash.xyz\nTelegram: https://t.me/+-WdbjuIWbwMxNGM0\nWhatsApp: https://chat.whatsapp.com/Lv16AnDIt2M98earngoZ2M?s=cl&p=i&iam=2"
def n(t): return len(re.sub(r'(https?://\S+|goodcash\.xyz)','x'*23,t))
out=["GOODCASH: 7 POSTS\n\nX: post the text with the 1600x900 poster, then paste the reply under it.\nTelegram: use the full version with the 1080x1080 poster.\n\nREPLY FOR EVERY X POST\n\n"+links+"\n"]
for t,b in posts:
    print(t,n(b)); assert n(b)<=280
    out.append(f"\n\nPOST {t.upper()}, FOR X\n\n{b}\n\n\nPOST {t.upper()}, FOR TELEGRAM\n\n{b}\n\n{links}\nX: https://x.com/usegoodcash\n")
print('reply',n(links)); open(sys.argv[1],'w').write(''.join(out))
