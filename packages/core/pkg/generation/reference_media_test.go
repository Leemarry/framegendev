package generation

import "testing"

func TestNormalizeReferencesPreservesRepeatedLegacyFrameSlots(t *testing.T) {
	url := "https://example.com/frame.png"
	for _, test := range []struct {
		name    string
		request Request
		want    int
	}{
		{"same image as both frames", Request{ReferenceURLs: []string{url, url}, Params: map[string]any{"videoMode": "startEndRequired"}}, 2},
		{"generic references remain deduplicated", Request{ReferenceURLs: []string{url, url}}, 1},
		{"typed and legacy copies are not duplicated", Request{ReferenceMedia: []ReferenceMedia{{Kind: KindImage, URL: url}}, ReferenceURLs: []string{url}, Params: map[string]any{"videoMode": "startEndRequired"}}, 1},
	} {
		t.Run(test.name, func(t *testing.T) {
			got, err := NormalizeReferences(test.request)
			if err != nil || len(got) != test.want {
				t.Fatalf("references = %+v, err = %v; want %d", got, err, test.want)
			}
		})
	}
}
