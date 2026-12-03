"""Reviewed Korean fixed cues that include names from the game."""
TERMS = {"스탠턴":"Stanton","파이로":"Pyro","오리슨":"Orison","티타늄":"Titanium","금 어디서":"Gold 어디서"}
def mixed_line(text):
    for ko,en in TERMS.items():
        text=text.replace(ko,en)
    return text
