function profile(id: string) {
  return /^\d{17,20}$/.test(id) ? `https://discord.com/users/${id}` : null;
}

const remove = phoenix.ui.addMessageAction({
  label: "Copy user URL",
  visible: ({ message }) => Boolean(message?.author?.id && profile(message.author.id)),
  onPress: ({ message }) => {
    const url = message?.author?.id && profile(message.author.id);
    if (!url) return;
    phoenix.ui.copy(url);
    phoenix.ui.toast("User URL copied");
  },
});
phoenix.onUnload(remove);
