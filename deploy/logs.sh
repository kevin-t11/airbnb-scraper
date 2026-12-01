#!/usr/bin/env bash
exec journalctl -u airbnb-scraper -f -n "${1:-100}"
