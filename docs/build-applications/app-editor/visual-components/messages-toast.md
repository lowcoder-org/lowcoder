# Messages / Toast

The Toast component is a versatile tool for displaying brief notifications ("toasts") within an application. It supports various configurations to customize the appearance, behavior, and placement of toasts. Below is the documentation for the Toast component and its methods.

Every app has a toast component named `toast`. Add more from the Insert panel when you need other settings or event handlers.

#### Syntax

```javascript
toast.open(title, options);
// toast.open(title: string, options?: { description?: string, id?: string | number, duration?: number,
//   placement?: "top" | "topLeft" | "topRight" | "bottom" | "bottomLeft" | "bottomRight",
//   dismissible?: boolean, showProgress?: boolean, pauseOnHover?: boolean, style?: object,
//   format?: "text" | "markdown" }): Promise<string>

toast.show(); // shows the notification set up in the property panel
```

#### Parameters

* **`title`** (string): The title of the notification. When it is empty, the component's "Title" property is used. A notification with neither title nor description is not shown.
* **`options`** (Object): Optional. A setting that is left out is taken from the component's properties; the default given below is the one of a new component.
  * **`description`** (string): The text below the title.
  * **`id`** (string or number): The notification ID. `key` is accepted as an older name. Without it the component's "Notification ID" property is used, and when that is empty too, a new ID is generated. Any other kind of value (an object, a list, a boolean) is an error.
  * **`duration`** (number): Seconds before the notification closes by itself. Default `4.5`; `0` keeps it open.
  * **`placement`** (string): `"top"`, `"topLeft"`, `"topRight"`, `"bottom"`, `"bottomLeft"` or `"bottomRight"` (default).
  * **`dismissible`** (boolean): Whether the notification has a close button. Default `true`.
  * **`showProgress`** (boolean): Shows a progress bar of the remaining time. Default `false`.
  * **`pauseOnHover`** (boolean): Stops the timer while the pointer is over the notification. Default `true`.
  * **`style`** (object): CSS properties of the notification.
  * **`format`** (string): How title and description are shown: `"text"` (default) as they are, or `"markdown"`. See [Text Format](#text-format).

#### Return Value

`show`, `open`, `info`, `success`, `warn` and `error` return a promise of the notification ID:

```javascript
return toast.info("Order saved").then((id) => id);
```

#### Examples

**Basic Usage**

To display a simple toast with just a title:

```javascript
toast.open('Hello World!');
```

**With Description and Duration**

```javascript
toast.success("Query runs successfully", { description: "42 rows updated", duration: 10 });
```

**Custom Placement and Dismissibility**

To display a toast at the top of the screen, without a close button:

```javascript
toast.warn('Alert!', { description: 'System will undergo maintenance tonight.', placement: 'top', dismissible: false });
```

**With an ID**

```javascript
toast.info("Order 42 shipped", { id: "order-42", duration: 0 });
// later
toast.close("order-42");
```

#### Text Format

The property **Text Format** (script option `format`) is **Plain Text** by default: the text is shown as written, line breaks included. With **Markdown** the title and description may use Markdown (bold, links, lists, tables) and inline HTML such as `<b>` or `<br>`:

```javascript
toast.info("**Saved**", { format: "markdown", description: "Order <b>42</b><br>shipped" });
```

Scripts, `on*` attributes and `javascript:` links are removed, and links open in a new tab. The rest of the markup stays, as in the Text component: text from a user or a database can add links, images loaded from any address, and `style` attributes. Keep **Plain Text** for text you do not control. The first Markdown toast of a page may show "Loading..." for a moment.

#### Notification ID and Events

The property **Notification ID** names the notification that `show()` opens. A toast component exposes:

* **`notificationId`**: the configured "Notification ID".
* **`lastNotificationId`**: the ID of the notification the component showed last.
* **`eventNotificationId`**: the ID of the notification that raised the current `click` or `close` event.

The component raises **Click** when a notification is clicked and **Close** when it is closed, by the user, by its duration or by `close(id)`. To record in your database that a notification was seen, add a **Close** event handler to a component named, say, `toast1` that runs a query using `{{toast1.eventNotificationId}}`.

#### Customization

<figure><img src="../../../.gitbook/assets/Screenshot 2024-03-03 at 00.37.51.png" alt=""><figcaption></figcaption></figure>

The Toast component also provides additional methods for displaying toasts with predefined styles and icons corresponding to different notification types: `info`, `success`, `warn`, and `error`. These methods have the same signature and options as `toast.open`, but they display toasts with colors and icons that are appropriate for their respective notification types.

* A toast closes by itself after its duration; `duration: 0` keeps it open. `dismissible: false` only hides the close button.
* Showing a toast with the ID of an open one replaces it; it does not open a second one.
* The placement of the toast might need to be adjusted based on the overall layout and responsiveness of the application to ensure optimal visibility on different devices.

Each of these methods accepts the same parameters as `toast.open`.

* **`toast.info(title, options?)`**: Displays an informational toast with a blue icon.
* **`toast.success(title, options?)`**: Displays a success toast with a green icon.
* **`toast.warn(title, options?)`**: Displays a warning toast with a yellow icon.
* **`toast.error(title, options?)`**: Displays an error toast with a red icon.

**Additional Methods**

**`toast.close(id?)`**

Closes one notification and raises its **Close** event once.

* **Parameters**:
  * `id` (string or number, optional): The notification to close. Without it, the one the component showed last.

**`toast.destroy(id?)`**

The older method, kept for existing apps.

* **Parameters**:
  * `id` (string, optional): The notification to destroy. Without it, every notification on the page is removed and no **Close** event is raised.
