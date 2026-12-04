# Event handlers

In Lowcoder, event handlers are responsible for collecting and processing events from components and queries, and executing subsequent actions. For example, for a **Button** component, you can add an event handler to trigger the **Run query** action \*\*\*\* in response to the button **Click** event.

Set event handlers wisely to provide a reactive and responsive user experience (UX). For example, triggering a **get-all** query after **insert-new-data** query finishes enables table automatically refresh.

{% hint style="info" %}
You can add as many event handlers as you want for a single component or query, and these event handlers run concurrently.
{% endhint %}

## Events

### Component events

Different components have different events. For example, **Button** components only have a **Click** event.

**Input** components have **Change**, **Focus**, **Blur**, and **Submit** events.

### Query events

Running a query can result in success or failure, so queries have two events: **Success** or **Failure**. You can add event handlers to queries in Query editor.

## Actions

There are a number of event handler actions available in Lowcoder for handling different scenarios. Set them in the **Action** dropdown list in an event handler.

{% hint style="info" %}
See advanced on this page to know advanced settings.
{% endhint %}

### Run query

Trigger the selected query.

### Control components

To control a component, select a component in the **Component** dropdown list and call one of its methods in the **Method** dropdown list.

### Run JavaScript

Run your own JavaScript code when the event happens.

{% hint style="warning" %}
`await` cannot be used at the top level of the code. The code runs as the body of a function that is not `async`, so `await` there is a `SyntaxError` ("await is only valid in async functions"); the code editor marks it, and the handler does not run. To wait for a promise, wrap the code in an async function, call it, and return the promise it gives, so that the handler finishes when the function does and a failure inside is reported:

```javascript
return (async () => {
  const data = await query1.run();
  await input1.setValue(data);
})();
```

`query1.run()` resolves with the data of the query run, so use that value; `query1.data` read afterwards in the same code can still show the value from before the run, because the code sees the values as they were when it started.
{% endhint %}

### Set temporary state

Store data in a temporary state.

### Go to app <a href="#go-to-app" id="go-to-app"></a>

Navigate to an Lowcoder app with optional query or hash parameters.

| Parameter            | Function                                                                                            |
| -------------------- | --------------------------------------------------------------------------------------------------- |
| <p>URL Query<br></p> | <p>Append <code>?key1=value1&#x26;key2=value2...</code> to the URL of the app to be opened.<br></p> |
| URL Hash             | Append `#key1=value1&key2=value2...` to the URL of the app to be opened.                            |

#### **Use case**

In the **User list** app, click **See info** to navigate to the **User info** app, and the detailed information of the user in the selected row will be displayed.

1. The **User list** app passes `{{currentRow.id}}` in the table row as a URL Query parameter to the **User info** app.
2. The URL field of the **User info** app global variable will automatically resolve the URL requested by the app. In this case, the value of `url.query` is `{"id":3}`, so the query will retrieve the corresponding user info via `{{url.query.id}}`. See the figure below.

### Go to URL

Navigate to an external URL.

### Show notification

Show a floating notification of informational, success, warning, or error message.

### Copy to clipboard

Copy a value to the clipboard.

### Export data

Export data in a certain file type (TXT, JSON, CSV, and Excel).

## Advanced

### Only run when

The action can be triggered only under a specified condition. Configure the running condition of an event handler in **Only run when** option, and then the event handler runs only when this condition evaluates to `true`.

### Debounce and throttle

**Debounce** and **Throttle** reduce the frequency of triggering the action.

#### **Debounce**

Debounce delays an action. Once a debounce time is set, the action will not be executed immediately following the event until the debounce time passes. If the event occurs again before the time ends, the debounce time will be retimed. For example, an input component triggers a query once the user changes the text. If the query is expensive to run and you don't want to run it after every single character is typed, you can delay the execution of the query by setting the debounce time. Then the query will only run after the user finishes typing.

#### **Throttle**

Throttle lets an action happen only once during a specified period of time. By default, every single event triggers an action, but sometimes running an action can be costly. For example, you set an event handle to trigger **Run query** action \*\*\*\* to update data in response to the **Click** event, but you find that query too expensive to run, then you can set a throttle time to let the query run only once within a given time.
