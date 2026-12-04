# DynamoDB

DynamoDB is a fully managed NoSQL database service offered by Amazon Web Services (AWS) that provides fast and predictable performance with seamless scalability, making it ideal for applications with high scalability requirements.

## Prerequisites

* Get DynamoDB database connection parameters from the database owner.
* Refer to IP allowlist to add IP addresses of Lowcoder to your allowlist (if needed).

## Connect to DynamoDB data source

Follow the steps below:

1. Create a new data source in two ways. Note that this permission is restricted to workspace admins and developers.
   * Navigate to the **Data Sources** tab on [Lowcoder Homepage](https://lowcoder.dev) and click **New data source**.
   * When creating a new query in the app editor, click **+ New** > **+ New data source**.
2. Select **Database** > **DynamoDB** as the data source type.
3. Set its name and configure general settings, including access key ID, secret key. You can also set endpoint URL and region.
4. (Optional) Click **Test connection** to check whether the new data source is successfully connected.
5. Click **Save**, and it will be saved to your data source library.

## Values

In `Item` and `Key`, write plain JSON. A string, number, boolean and `null` are stored as such, an object as a map, and an array as a list in its order.

What plain JSON cannot express is written as a typed value, an object with exactly one member:

| Typed value | Stored as |
| --- | --- |
| `{"SS": ["a", "b"]}` | string set |
| `{"NS": [1, "2.5"]}` | number set |
| `{"BS": ["<base64>"]}` | binary set |
| `{"B": "<base64 or data URL>"}` | binary |
| `{"N": "12345678901234567890"}` | number, exactly as written |

`ExclusiveStartKey` can be written plainly like `Key` (`{"id": 1}`), or typed as `LastEvaluatedKey` answers it (`{"id": {"N": "1"}}`); both can be mixed in one key.

In what you write, an object with one member of one of these names and a value of that shape is always taken as a typed value, not as a map.

In query results, a binary is base64 text, and a number that JavaScript cannot hold exactly is a string of its digits. Sets are returned as arrays, so writing a read item back unchanged turns its sets into lists; write them as typed values to keep them. `ADD` and `DELETE` in an update expression work only on attributes stored as sets. Key attributes are strings, numbers or binaries.
