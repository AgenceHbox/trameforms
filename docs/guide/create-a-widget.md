# Create a widget

*[Version française](creer-un-widget.md)*

A **widget** is a field you build yourself when the Trameforms ones are not enough: a star rating, a counter,
a calculation… You only need to know how to copy and paste code. There is nothing to install.

You must be the **owner** or an **administrator** of the workspace. An editor can use and try widgets, but
not change them.

The administration is in French only for now. Button names are given as they appear on screen, with their
meaning in brackets.

## 1. Create the draft

In the menu, open **Widgets**, then click **Créer un widget** (create a widget).

1. Enter a **Nom** (name), for example "Star rating". The **Identifiant** (identifier) is suggested from the
   name and never changes afterwards.
2. Write a **Description courte** (short description). Pick a category and an icon if you like.
3. Under **Contenu du widget** (widget content), keep **J'écris ou je colle le code ici** (I write or paste
   the code here).

## 2. Paste the code

A working example is already there. Replace it with this one.

**HTML**

```html
<div id="rating" role="radiogroup"></div>
```

**CSS**

```css
#rating { display: flex; flex-wrap: wrap; gap: 8px; }
label { padding: 10px 14px; border: 1px solid #767676; border-radius: 8px; font: 16px sans-serif; }
label:has(:checked) { background: #ffe08a; }
```

**JavaScript**

```js
JFCustomWidget.subscribe("ready", (data) => {
  const zone = document.getElementById("rating");
  zone.setAttribute("aria-label", JFCustomWidget.getWidgetSetting("QuestionLabel"));
  const maximum = JFCustomWidget.getWidgetSetting("maximum") || 5;

  for (let rating = 1; rating <= maximum; rating += 1) {
    const star = document.createElement("label");
    const button = document.createElement("input");
    button.type = "radio";
    button.name = "rating";
    button.checked = rating === data.value;
    button.onchange = () => JFCustomWidget.sendData({ value: rating });
    star.append(button, ` ${rating} ★`);
    zone.append(star);
  }
});
```

Two lines matter:

- `subscribe("ready", …)` runs at start-up. `data.value` holds the answer already given, for instance when
  the visitor goes back.
- `sendData({ value: … })` sends the answer to the form. Call it on **every change**.

## 3. Describe the answer and the settings

- Under **Réponse envoyée au formulaire** (answer sent to the form), keep **Un nombre** (a number) and
  **Nombres entiers seulement** (whole numbers only), then set the minimum to 1 and the maximum to 10.
  Trameforms refuses any other answer.
- Under **Paramètres** (settings), the starting example already has one, "Pas" (step). Click **Modifier**
  (edit) and change it: visible name "Number of stars", name in the code `maximum`, **Information** (help
  text) empty, type **Nombre** (number), default value `5`. You can then set it in each form. **Ajouter un
  paramètre** (add a setting) creates more.

## 4. Try it, then activate it

**Aperçu en direct** (live preview) shows the widget next to the code. Click a rating: **Ce que recevrait le
formulaire** (what the form would receive) shows the value and whether it is accepted. An error in the code
is shown with its line number.

When everything works:

1. click **Créer le brouillon** (create the draft);
2. click **Activer** (activate), read the summary, then confirm.

## 5. Add it to a form

Open your form. Under **Champs** (fields), your widget is in **Bibliothèque de widgets** (widget library).
Drag it into the form, or click it. In the window that opens, the **Widget** tab holds your settings. Save,
then publish.

The answer arrives with the others: in the list of answers, the export and the automatic delivery.

## Change or remove a widget

- **Change**: open the widget and click **Créer une nouvelle version** (create a new version). Published
  forms keep the old one; they take the new one the next time you publish them.
- **Désactiver** (disable): it is no longer offered, but published forms keep working.
- **Supprimer** (delete): refused while a published form uses it.

## Reuse a Jotform widget

A widget written for Jotform often works unchanged: paste its HTML, CSS and JavaScript into the three areas.
You can leave the `<script src="…JotFormCustomWidget.min.js">` line: it is ignored, because the equivalent is
already there.

Good to know:

- `subscribe`, `sendData`, `sendSubmit`, `getWidgetSettings`, `getWidgetSetting`, `requestFrameResize` and
  `isWidgetRequired` work; `replaceWidget` and `JFCustomWidgetUtils` do not.
- Recreate the widget's settings under **Paramètres**, with the same names in the code.
- Cookies, browser storage, pop-up windows, camera and location are not available.
- Check that its licence lets you reuse it.

Full details, in French: [Widgets de bibliothèque](../widgets/bibliotheque.md#compatibilité-jotform).

## Share a widget

On the widget's page, **Exporter** (export) downloads a `.trameforms-widget` file. Send it to anyone you like.

To install it, that person opens **Widgets**, clicks **Importer un widget** (import a widget) and picks the
file. They see the author, the version and the sites contacted, then click **Installer sans activer** (install
without activating). The widget does nothing until they activate it from its page.

The file contains all the code and all the settings: **never** put a password or a key in it.

## Security

- The widget runs in an isolated frame. It cannot see the page, the cookies or the other answers.
- It can only reach the sites listed under **Sites contactés** (sites contacted). Any other call is blocked,
  and the preview tells you.
- Trameforms does not check what a widget received from someone else does. Only activate widgets whose origin
  you know.

## Personal data (GDPR)

- What a visitor enters in the widget is an answer like any other: only ask for what you need.
- A contacted site may receive the visitor's **IP address** and what they enter. The form says so under the
  field. Also list that site among the recipients in your privacy policy.
- A widget **hosted elsewhere** only opens if the visitor clicks **Afficher ce champ** (show this field). Its
  content can change without notice: paste the code instead when you can.
- The most private widget contacts nobody: leave **Sites contactés** empty.
